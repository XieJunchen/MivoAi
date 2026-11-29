import json

from fastapi.testclient import TestClient

from app.adapters.persistence.database import Database
from app.adapters.persistence.sqlite.providers import ProviderRepository
from app.adapters.persistence.sqlite.workflows import ComfyWorkflowRepository
from app.adapters.workflows.templates import FileWorkflowTemplateSource
from app.main import create_app
from app.modules.providers import ProviderService
from app.shared.secrets import SecretBox
from tests.fakes import FakeCodexClient


class FakeTextClient:
    async def chat(self, **kwargs):
        if False:
            yield kwargs


def write_template(directory, *, default_for: str | None = None):
    directory.mkdir()
    (directory / "template.json").write_text(
        json.dumps(
            {
                "slug": "test-image",
                "version": 1,
                "sourceFilename": "test-workflow.json",
                "name": "测试图片工作流",
                "capability": "image_generation",
                "defaultFor": default_for,
                "workflow": {
                    "apiGraph": {"1": {"class_type": "SaveImage", "inputs": {}}},
                    "bindings": {},
                    "parameters": [
                        {
                            "key": "prompt",
                            "label": "提示词",
                            "type": "string",
                            "required": True,
                        }
                    ],
                    "inputCatalog": [],
                    "topology": {"nodes": [], "links": []},
                    "outputNodeId": "1",
                },
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )


def test_template_source_installs_portable_workflow_once(tmp_path) -> None:
    template_dir = tmp_path / "templates"
    write_template(template_dir)
    database = Database(tmp_path / "templates.db")
    repository = ComfyWorkflowRepository(database)
    source = FileWorkflowTemplateSource(template_dir)

    templates = source.list()
    assert len(templates) == 1
    assert repository.install_template(templates[0]) is True
    assert repository.install_template(templates[0]) is False

    record = repository.get_by_source_filename("test-workflow.json")
    assert record is not None
    assert record.id == "builtin-test-image"
    assert record.model_id == "template-test-image"
    assert record.status == "untested"
    with database.transaction() as connection:
        model = connection.execute(
            "SELECT enabled, integration_status FROM models WHERE id = ?",
            (record.model_id,),
        ).fetchone()
        stored = connection.execute(
            "SELECT parameter_schema_json FROM comfy_workflows WHERE id = ?",
            (record.id,),
        ).fetchone()
    assert model["enabled"] == 0
    assert model["integration_status"] == "testing"
    assert json.loads(stored["parameter_schema_json"])[0]["key"] == "prompt"
    database.close()


def test_deleted_template_is_not_reinstalled_on_next_start(tmp_path) -> None:
    template_dir = tmp_path / "templates"
    write_template(template_dir)
    database = Database(tmp_path / "deleted-template.db")
    repository = ComfyWorkflowRepository(database)
    template = FileWorkflowTemplateSource(template_dir).list()[0]

    assert repository.install_template(template) is True
    assert repository.delete("builtin-test-image") is True
    assert repository.install_template(template) is False

    with database.transaction() as connection:
        model = connection.execute(
            """
            SELECT enabled, integration_status FROM models
            WHERE id = 'template-test-image'
            """
        ).fetchone()
    assert model["enabled"] == 0
    assert model["integration_status"] == "deleted"
    database.close()


def test_template_default_only_fills_empty_preference(tmp_path) -> None:
    database = Database(tmp_path / "defaults.db")
    repository = ProviderRepository(database)
    service = ProviderService(
        repository,
        SecretBox(tmp_path / "master.key"),
        FakeTextClient(),
    )

    assert service.set_default_media_model_if_empty(
        "comfy-flux-image",
        "image",
    )
    preferences = service.get_preferences()
    assert preferences["defaultImageModelId"] == "comfy-flux-image"

    with database.transaction() as connection:
        connection.execute(
            """
            INSERT INTO models
                (id, provider_id, model_key, name, capabilities_json,
                 execution_mode, enabled, integration_status)
            VALUES ('alternate-image', 'comfyui', 'alternate', 'Alternate',
                    '["image_generation"]', 'sync', 1, 'ready')
            """
        )
    assert not service.set_default_media_model_if_empty(
        "alternate-image",
        "image",
    )
    assert service.get_preferences()["defaultImageModelId"] == "comfy-flux-image"
    database.close()


def test_application_startup_installs_builtin_templates_idempotently(
    tmp_path,
) -> None:
    database_path = tmp_path / "startup-templates.db"
    for _ in range(2):
        app = create_app(FakeCodexClient(), database_path=database_path)
        with TestClient(app) as client:
            assert client.get("/health").status_code == 200

    database = Database(database_path)
    with database.transaction() as connection:
        rows = connection.execute(
            """
            SELECT source_filename, status
            FROM comfy_workflows
            WHERE id LIKE 'builtin-%'
            ORDER BY source_filename
            """
        ).fetchall()
    assert len(rows) == 7
    assert {row["status"] for row in rows} == {"untested"}
    database.close()
