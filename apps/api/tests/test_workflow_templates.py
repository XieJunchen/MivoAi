import asyncio
import json
from copy import deepcopy
from dataclasses import replace
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.adapters.persistence.database import Database
from app.adapters.persistence.sqlite.providers import ProviderRepository
from app.adapters.persistence.sqlite.workflows import ComfyWorkflowRepository
from app.adapters.workflows.templates import FileWorkflowTemplateSource
from app.main import create_app
from app.modules.providers import ProviderService
from app.modules.workflows.application import WorkflowService
from app.modules.workflows.converter import apply_parameter_schema
from app.modules.workflows.domain import workflow_fingerprint
from app.shared.secrets import SecretBox
from tests.fakes import FakeCodexClient


def minimax_reference_template():
    directory = (
        Path(__file__).resolve().parents[1]
        / "app/modules/workflows/builtin_templates"
    )
    return next(
        template for template in FileWorkflowTemplateSource(directory).list()
        if template.slug == "minimax_h3_image_multiref"
    )


def test_minimax_reference_template_samples_before_decoding_final_image():
    template = minimax_reference_template()
    graph = apply_parameter_schema(
        template.api_graph,
        list(template.parameter_schema),
        values={"prompt": "背景是米白色。", "resolution": "2K", "aspectRatio": "16:9"},
        uploaded_assets_by_parameter={"assets": ["character.png"]},
    )

    assert template.version == 3
    assert graph["23:7"]["inputs"]["cfg"] == 1
    assert graph["23:7"]["inputs"]["steps"] == 6
    assert graph["23:5"]["inputs"]["images.image_0"] == ["28", 0]
    assert graph["28"]["inputs"]["image"] == "character.png"
    assert "29" not in graph
    assert "images.image_1" not in graph["23:5"]["inputs"]
    assert graph["23:5"]["inputs"]["prompt"] == "背景是米白色。"
    assert graph["14"]["inputs"]["megapixels"] == 4
    assert graph["23:8"]["inputs"]["samples"] == ["23:7", 0]
    assert graph[template.output_node_id]["inputs"]["images"] == ["23:8", 0]
    assert template.api_graph["28"]["inputs"]["image"] == "reference_1.png"


@pytest.mark.parametrize("customized", [None, "cfg", "schema", "model", "catalog"])
def test_known_minimax_sampler_repair_preserves_custom_configuration(tmp_path, customized):
    template = minimax_reference_template()
    graph = deepcopy(template.api_graph)
    graph["23:7"]["inputs"]["cfg"] = 8
    catalog = deepcopy(list(template.input_catalog))
    for item in catalog:
        if item.get("nodeId") == "23:7" and item.get("field") == "cfg":
            item["default"] = "euler"
        if item.get("nodeId") == "23:7" and item.get("field") == "sampler_name":
            item["default"] = "simple"
    schema = deepcopy(list(template.parameter_schema))
    if customized == "cfg":
        graph["23:7"]["inputs"]["cfg"] = 3
    if customized == "schema":
        schema.append({"key": "cfg", "bindings": [{"nodeId": "23:7", "field": "cfg"}]})
    if customized == "catalog":
        for item in catalog:
            if item.get("nodeId") == "23:7" and item.get("field") == "cfg":
                item["default"] = 8
    database = Database(tmp_path / "minimax-repair.db")
    repository = ComfyWorkflowRepository(database)
    repository.install_template(replace(
        template, version=1, api_graph=graph,
        input_catalog=tuple(catalog), parameter_schema=tuple(schema),
    ))
    record = repository.get_by_source_filename(template.source_filename)
    repository.set_enabled(record.id, True)
    with database.transaction() as connection:
        config = json.loads(connection.execute(
            "SELECT config_json FROM models WHERE id = ?", (record.model_id,)
        ).fetchone()["config_json"])
        config["customSetting"] = "keep"
        if customized == "model":
            config["apiGraph"]["23:7"]["inputs"]["cfg"] = 2
        connection.execute(
            "UPDATE models SET config_json = ? WHERE id = ?",
            (json.dumps(config), record.model_id),
        )
    expected_count = 0 if customized else 1

    assert repository.repair_minimax_image_sampling() == expected_count
    assert repository.repair_minimax_image_sampling() == 0
    repaired = repository.get(record.id)
    assert repaired.status == "ready"
    assert repaired.model_id == record.model_id
    assert repaired.parameter_schema == schema
    assert repaired.api_graph["23:7"]["inputs"]["cfg"] == (
        graph["23:7"]["inputs"]["cfg"] if customized else 1
    )
    with database.transaction() as connection:
        model = connection.execute(
            "SELECT enabled, config_json FROM models WHERE id = ?", (record.model_id,)
        ).fetchone()
    actual_config = json.loads(model["config_json"])
    assert model["enabled"] == 1
    assert actual_config["customSetting"] == "keep"
    assert actual_config["parameters"] == schema
    if customized:
        assert actual_config == config
        assert repaired.input_catalog == catalog
    else:
        assert actual_config["apiGraph"] == repaired.api_graph
        defaults = {
            item["field"]: item.get("default") for item in repaired.input_catalog
            if item.get("nodeId") == "23:7"
        }
        assert defaults["cfg"] == 1
        assert defaults["sampler_name"] == "euler"
    database.close()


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


def test_discovery_merges_legacy_standard_filenames_into_canonical_rows(tmp_path):
    database = Database(tmp_path / "workflow-discovery-dedupe.db")
    repository = ComfyWorkflowRepository(database)
    template_dir = (
        Path(__file__).resolve().parents[1]
        / "app/modules/workflows/builtin_templates"
    )
    templates = FileWorkflowTemplateSource(template_dir)
    for template in templates.list():
        if template.slug in {"minimax_h3_image_t2i", "minimax_h3_video_flf2v"}:
            repository.install_template(template)

    class FakeComfyCatalog:
        async def list_workflows(self, base_url):
            return [
                "MiniMax文生图.json",
                "mivo_std_minimax_h3_image_t2i.json",
                "MiniMax首尾帧视频生成.json",
                "MiniMax首尾帧视频.json",
                "mivo_std_minimax_h3_video_flf2v.json",
                "custom_video.json",
            ]

    service = WorkflowService(
        repository,
        FakeComfyCatalog(),
        None,
        templates=templates,
    )
    catalog = asyncio.run(service.discover())
    workflows = catalog["workflows"]
    filenames = [item["filename"] for item in workflows]

    assert filenames.count("MiniMax文生图.json") == 1
    assert filenames.count("MiniMax首尾帧视频生成.json") == 1
    assert "mivo_std_minimax_h3_image_t2i.json" not in filenames
    assert "MiniMax首尾帧视频.json" not in filenames
    assert "mivo_std_minimax_h3_video_flf2v.json" not in filenames
    assert "custom_video.json" in filenames
    assert all(
        item["imported"]
        for item in workflows
        if item["filename"] in {
            "MiniMax文生图.json",
            "MiniMax首尾帧视频生成.json",
        }
    )
    database.close()


def test_discovery_deduplicates_imported_alias_records_when_comfyui_is_offline(
    tmp_path,
):
    database = Database(tmp_path / "workflow-offline-dedupe.db")
    repository = ComfyWorkflowRepository(database)
    templates = FileWorkflowTemplateSource(
        Path(__file__).resolve().parents[1]
        / "app/modules/workflows/builtin_templates"
    )
    for template in templates.list():
        if template.slug in {"minimax_h3_image_t2i", "minimax_h3_video_flf2v"}:
            repository.install_template(template)

    class OfflineComfyCatalog:
        async def list_workflows(self, base_url):
            from app.shared.errors import AppServerError

            raise AppServerError("ComfyUI 不可用")

    service = WorkflowService(
        repository,
        OfflineComfyCatalog(),
        None,
        templates=templates,
    )
    catalog = asyncio.run(service.discover())
    filenames = [item["filename"] for item in catalog["workflows"]]

    assert len(filenames) == len(set(filenames))
    assert "MiniMax文生图.json" in filenames
    assert "MiniMax首尾帧视频生成.json" in filenames
    assert len(filenames) == 2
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


def test_known_template_upgrade_preserves_identity_and_custom_model_settings(tmp_path):
    canonical = minimax_reference_template()
    old_graph = deepcopy(canonical.api_graph)
    old_graph["23:7"]["inputs"]["cfg"] = 2
    old = replace(canonical, version=2, api_graph=old_graph)
    database = Database(tmp_path / "known-template-upgrade.db")
    repository = ComfyWorkflowRepository(database)
    assert repository.install_template(old)
    record = repository.get_by_source_filename(canonical.source_filename)
    assert record is not None
    repository.set_enabled(record.id, True)
    definition = {
        "apiGraph": record.api_graph,
        "bindings": record.bindings,
        "parameters": record.parameter_schema,
        "inputCatalog": record.input_catalog,
        "topology": record.topology,
        "outputNodeId": record.output_node_id,
    }
    with database.transaction() as connection:
        model = connection.execute(
            "SELECT config_json FROM models WHERE id = ?", (record.model_id,),
        ).fetchone()
        config = json.loads(model["config_json"])
        config["localSetting"] = "preserve"
        connection.execute(
            "UPDATE models SET config_json = ? WHERE id = ?",
            (json.dumps(config), record.model_id),
        )
    upgrade = replace(
        canonical,
        replaces_fingerprints=(workflow_fingerprint(definition),),
    )

    assert repository.install_template(upgrade)
    assert not repository.install_template(upgrade)
    upgraded = repository.get(record.id)
    assert upgraded is not None
    assert upgraded.model_id == record.model_id
    assert upgraded.api_graph == canonical.api_graph
    assert upgraded.status == "untested"
    assert upgraded.test_asset_id is None
    with database.transaction() as connection:
        model = connection.execute(
            "SELECT enabled, integration_status, config_json FROM models WHERE id = ?",
            (record.model_id,),
        ).fetchone()
    assert model["enabled"] == 0
    assert model["integration_status"] == "testing"
    assert json.loads(model["config_json"])["localSetting"] == "preserve"
    database.close()


def test_known_template_upgrade_skips_customized_workflow(tmp_path):
    canonical = minimax_reference_template()
    old_graph = deepcopy(canonical.api_graph)
    old_graph["23:7"]["inputs"]["cfg"] = 2
    database = Database(tmp_path / "custom-template-upgrade.db")
    repository = ComfyWorkflowRepository(database)
    customized = replace(canonical, api_graph=old_graph)
    assert repository.install_template(customized)
    record = repository.get_by_source_filename(canonical.source_filename)
    assert record is not None
    upgrade = replace(
        canonical,
        replaces_fingerprints=("f" * 64,),
    )

    assert not repository.install_template(upgrade)
    assert repository.get(record.id).api_graph == old_graph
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
    assert len(rows) == 9
    assert {row["status"] for row in rows} == {"untested"}
    database.close()
