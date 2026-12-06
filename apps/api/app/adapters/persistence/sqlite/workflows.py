"""SQLite repository for imported ComfyUI workflows."""

from __future__ import annotations

import json
import uuid
from typing import Any

from app.adapters.persistence.database import Database
from app.modules.workflows.domain import (
    ComfyWorkflowRecord,
    ConvertedWorkflow,
    WorkflowTemplate,
    workflow_fingerprint,
)


class ComfyWorkflowRepository:
    """Keep workflow graph snapshots separate from the public model catalog."""

    def __init__(self, database: Database) -> None:
        self._database = database

    def repair_minimax_image_sampling(self) -> int:
        """Repair the known seed-widget offset in the shipped reference workflow."""

        changed = 0
        with self._database.transaction() as connection:
            rows = connection.execute(
                """
                SELECT w.id, w.model_id, w.api_graph_json,
                       w.input_catalog_json, w.parameter_schema_json, m.config_json
                FROM comfy_workflows w JOIN models m ON m.id = w.model_id
                WHERE w.source_filename = 'mivo_std_minimax_h3_image_multiref.json'
                """
            ).fetchall()
            for row in rows:
                graph = json.loads(row["api_graph_json"])
                catalog = json.loads(row["input_catalog_json"] or "[]")
                schema = json.loads(row["parameter_schema_json"] or "[]")
                config = json.loads(row["config_json"] or "{}")
                sampler = graph.get("23:7", {})
                inputs = sampler.get("inputs", {})
                corrupt_cfg = next(
                    (
                        item for item in catalog
                        if item.get("nodeId") == "23:7"
                        and item.get("field") == "cfg"
                        and item.get("default") == "euler"
                    ),
                    None,
                )
                customized_cfg = any(
                    binding.get("nodeId") == "23:7" and binding.get("field") == "cfg"
                    for parameter in schema
                    for binding in parameter.get("bindings", [])
                )
                if (
                    corrupt_cfg is None
                    or customized_cfg
                    or sampler.get("class_type") != "KSampler"
                    or inputs.get("cfg") != 8
                    or inputs.get("steps") != 6
                    or inputs.get("sampler_name") != "euler"
                    or inputs.get("scheduler") != "simple"
                    or config.get("apiGraph") != graph
                ):
                    continue
                inputs["cfg"] = 1
                corrupt_cfg["default"] = 1
                for item in catalog:
                    if (
                        item.get("nodeId") == "23:7"
                        and item.get("field") == "sampler_name"
                        and item.get("default") == "simple"
                    ):
                        item["default"] = "euler"
                config["apiGraph"] = graph
                connection.execute(
                    """
                    UPDATE comfy_workflows
                    SET api_graph_json = ?, input_catalog_json = ?,
                        updated_at = CURRENT_TIMESTAMP
                    WHERE id = ?
                    """,
                    (
                        json.dumps(graph, ensure_ascii=False),
                        json.dumps(catalog, ensure_ascii=False),
                        row["id"],
                    ),
                )
                connection.execute(
                    """
                    UPDATE models SET config_json = ?, updated_at = CURRENT_TIMESTAMP
                    WHERE id = ?
                    """,
                    (json.dumps(config, ensure_ascii=False), row["model_id"]),
                )
                changed += 1
        return changed

    def normalize_standard_capabilities(self) -> int:
        """Backfill semantic capabilities for imported deterministic utilities."""

        utilities = {
            "mivo_std_remove_background.json": "image_processing",
            "mivo_std_extract_first_frame.json": "image_processing",
            "mivo_std_extract_last_frame.json": "image_processing",
            "mivo_std_image_upscale.json": "image_processing",
        }
        changed = 0
        with self._database.transaction() as connection:
            rows = connection.execute(
                """
                SELECT id, source_filename, capability, model_id
                FROM comfy_workflows
                """
            ).fetchall()
            for row in rows:
                capability = utilities.get(str(row["source_filename"]))
                if not capability or row["capability"] == capability:
                    continue
                connection.execute(
                    """
                    UPDATE comfy_workflows
                    SET capability = ?, updated_at = CURRENT_TIMESTAMP
                    WHERE id = ?
                    """,
                    (capability, row["id"]),
                )
                connection.execute(
                    """
                    UPDATE models
                    SET capabilities_json = ?, execution_mode = 'sync',
                        updated_at = CURRENT_TIMESTAMP
                    WHERE id = ?
                    """,
                    (json.dumps([capability]), row["model_id"]),
                )
                changed += 1
        return changed

    def upsert(
        self,
        *,
        source_filename: str,
        name: str,
        converted: ConvertedWorkflow,
    ) -> ComfyWorkflowRecord:
        bindings = converted.bindings.to_dict()
        with self._database.transaction() as connection:
            existing = connection.execute(
                "SELECT id, model_id FROM comfy_workflows WHERE source_filename = ?",
                (source_filename,),
            ).fetchone()
            workflow_id = existing["id"] if existing else str(uuid.uuid4())
            model_id = existing["model_id"] if existing else f"comfy-wf-{uuid.uuid4()}"
            config_json = json.dumps(
                {
                    "kind": "comfy_workflow",
                    "workflowId": workflow_id,
                    "apiGraph": converted.api_graph,
                    "bindings": bindings,
                    "parameters": list(converted.parameter_schema),
                    "outputNodeId": converted.output_node_id,
                },
                ensure_ascii=False,
            )
            connection.execute(
                """
                INSERT INTO models
                    (id, provider_id, model_key, name, capabilities_json,
                     execution_mode, enabled, integration_status, config_json)
                VALUES (?, 'comfyui', ?, ?, ?, ?, 0, 'testing', ?)
                ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    model_key = excluded.model_key,
                    capabilities_json = excluded.capabilities_json,
                    execution_mode = excluded.execution_mode,
                    enabled = 0,
                    integration_status = 'testing',
                    config_json = excluded.config_json,
                    updated_at = CURRENT_TIMESTAMP
                """,
                (
                    model_id,
                    f"workflow:{workflow_id}",
                    name,
                    json.dumps([converted.capability]),
                    (
                        "async"
                        if converted.capability
                        in {"video_generation", "video_processing"}
                        else "sync"
                    ),
                    config_json,
                ),
            )
            connection.execute(
                """
                INSERT INTO comfy_workflows
                    (id, source_filename, name, capability, status, api_graph_json,
                     bindings_json, parameter_schema_json, input_catalog_json,
                     topology_json, output_node_id, model_id)
                VALUES (?, ?, ?, ?, 'untested', ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(source_filename) DO UPDATE SET
                    name = excluded.name,
                    capability = excluded.capability,
                    status = 'untested',
                    test_asset_id = NULL,
                    test_message = NULL,
                    last_tested_at = NULL,
                    api_graph_json = excluded.api_graph_json,
                    bindings_json = excluded.bindings_json,
                    parameter_schema_json = excluded.parameter_schema_json,
                    input_catalog_json = excluded.input_catalog_json,
                    topology_json = excluded.topology_json,
                    output_node_id = excluded.output_node_id,
                    updated_at = CURRENT_TIMESTAMP
                """,
                (
                    workflow_id,
                    source_filename,
                    name,
                    converted.capability,
                    json.dumps(converted.api_graph, ensure_ascii=False),
                    json.dumps(bindings, ensure_ascii=False),
                    json.dumps(
                        [dict(item) for item in converted.parameter_schema],
                        ensure_ascii=False,
                    ),
                    json.dumps(
                        [dict(item) for item in converted.input_catalog],
                        ensure_ascii=False,
                    ),
                    json.dumps(converted.topology, ensure_ascii=False),
                    converted.output_node_id,
                    model_id,
                ),
            )
        record = self.get(workflow_id)
        if not record:
            raise RuntimeError("工作流保存失败")
        return record

    def get(self, workflow_id: str) -> ComfyWorkflowRecord | None:
        with self._database.transaction() as connection:
            row = connection.execute(
                "SELECT * FROM comfy_workflows WHERE id = ?", (workflow_id,)
            ).fetchone()
        return _record(row)

    def get_by_source_filename(
        self,
        source_filename: str,
    ) -> ComfyWorkflowRecord | None:
        with self._database.transaction() as connection:
            row = connection.execute(
                "SELECT * FROM comfy_workflows WHERE source_filename = ?",
                (source_filename,),
            ).fetchone()
        return _record(row)

    def list(self) -> list[ComfyWorkflowRecord]:
        with self._database.transaction() as connection:
            rows = connection.execute(
                "SELECT * FROM comfy_workflows ORDER BY updated_at DESC, rowid DESC"
            ).fetchall()
        return [record for row in rows if (record := _record(row))]

    def install_template(self, template: WorkflowTemplate) -> bool:
        existing = self.get_by_source_filename(template.source_filename)
        if existing:
            return self._upgrade_known_template(template)
        workflow_id = f"builtin-{template.slug}"
        model_id = f"template-{template.slug}"
        with self._database.transaction() as connection:
            tombstone = connection.execute(
                """
                SELECT integration_status FROM models
                WHERE id = ?
                """,
                (model_id,),
            ).fetchone()
        if tombstone and tombstone["integration_status"] == "deleted":
            return False
        config_json = json.dumps(
            {
                "kind": "comfy_workflow",
                "workflowId": workflow_id,
                "apiGraph": template.api_graph,
                "bindings": template.bindings,
                "parameters": list(template.parameter_schema),
                "outputNodeId": template.output_node_id,
                "templateSlug": template.slug,
                "templateVersion": template.version,
            },
            ensure_ascii=False,
        )
        with self._database.transaction() as connection:
            connection.execute(
                """
                INSERT INTO models
                    (id, provider_id, model_key, name, capabilities_json,
                     execution_mode, enabled, integration_status, config_json)
                VALUES (?, 'comfyui', ?, ?, ?, ?, 0, 'testing', ?)
                """,
                (
                    model_id,
                    f"template:{template.slug}",
                    template.name,
                    json.dumps([template.capability]),
                    (
                        "async"
                        if template.capability
                        in {"video_generation", "video_processing"}
                        else "sync"
                    ),
                    config_json,
                ),
            )
            connection.execute(
                """
                INSERT INTO comfy_workflows
                    (id, source_filename, name, capability, status,
                     api_graph_json, bindings_json, parameter_schema_json,
                     input_catalog_json, topology_json, output_node_id, model_id)
                VALUES (?, ?, ?, ?, 'untested', ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    workflow_id,
                    template.source_filename,
                    template.name,
                    template.capability,
                    json.dumps(template.api_graph, ensure_ascii=False),
                    json.dumps(template.bindings, ensure_ascii=False),
                    json.dumps(
                        [dict(item) for item in template.parameter_schema],
                        ensure_ascii=False,
                    ),
                    json.dumps(
                        [dict(item) for item in template.input_catalog],
                        ensure_ascii=False,
                    ),
                    json.dumps(template.topology, ensure_ascii=False),
                    template.output_node_id,
                    model_id,
                ),
            )
        return True

    def _upgrade_known_template(self, template: WorkflowTemplate) -> bool:
        """Replace only exact shipped snapshots and retain IDs and model settings."""

        if not template.replaces_fingerprints:
            return False
        with self._database.transaction() as connection:
            row = connection.execute(
                "SELECT * FROM comfy_workflows WHERE source_filename = ?",
                (template.source_filename,),
            ).fetchone()
            record = _record(row)
            if not record:
                return False
            definition = {
                "apiGraph": record.api_graph, "bindings": record.bindings,
                "parameters": record.parameter_schema, "inputCatalog": record.input_catalog,
                "topology": record.topology, "outputNodeId": record.output_node_id,
            }
            if workflow_fingerprint(definition) not in template.replaces_fingerprints:
                return False
            model = connection.execute(
                "SELECT config_json FROM models WHERE id = ?", (record.model_id,),
            ).fetchone()
            config = json.loads(model["config_json"] or "{}") if model else {}
            if any(config.get(key) != definition[key] for key in (
                "apiGraph", "bindings", "parameters", "outputNodeId",
            )):
                return False
            config.update({
                "apiGraph": template.api_graph, "bindings": template.bindings,
                "parameters": list(template.parameter_schema),
                "outputNodeId": template.output_node_id,
                "templateSlug": template.slug, "templateVersion": template.version,
            })
            connection.execute(
                """
                UPDATE comfy_workflows
                SET api_graph_json = ?, bindings_json = ?, parameter_schema_json = ?,
                    input_catalog_json = ?, topology_json = ?, output_node_id = ?,
                    status = 'untested', test_asset_id = NULL, last_tested_at = NULL,
                    test_message = '工作流模板已升级，请重新测试',
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
                """,
                (
                    json.dumps(template.api_graph, ensure_ascii=False),
                    json.dumps(template.bindings, ensure_ascii=False),
                    json.dumps(list(template.parameter_schema), ensure_ascii=False),
                    json.dumps(list(template.input_catalog), ensure_ascii=False),
                    json.dumps(template.topology, ensure_ascii=False), template.output_node_id,
                    record.id,
                ),
            )
            connection.execute(
                """
                UPDATE models SET config_json = ?, enabled = 0,
                    integration_status = 'testing', updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
                """,
                (json.dumps(config, ensure_ascii=False), record.model_id),
            )
        return True

    def set_enabled(self, workflow_id: str, enabled: bool) -> None:
        with self._database.transaction() as connection:
            row = connection.execute(
                "SELECT model_id FROM comfy_workflows WHERE id = ?", (workflow_id,)
            ).fetchone()
            if not row:
                return
            connection.execute(
                """
                UPDATE models SET enabled = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
                """,
                (int(enabled), row["model_id"]),
            )
            connection.execute(
                """
                UPDATE comfy_workflows
                SET status = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
                """,
                ("ready" if enabled else "disabled", workflow_id),
            )

    def save_test_result(
        self,
        workflow_id: str,
        *,
        asset_id: str | None,
        message: str,
        success: bool,
    ) -> None:
        with self._database.transaction() as connection:
            row = connection.execute(
                "SELECT model_id FROM comfy_workflows WHERE id = ?", (workflow_id,)
            ).fetchone()
            if not row:
                return
            connection.execute(
                """
                UPDATE comfy_workflows
                SET test_asset_id = ?, test_message = ?, status = ?,
                    last_tested_at = CURRENT_TIMESTAMP,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
                """,
                (
                    asset_id or None,
                    message,
                    "ready" if success else "failed",
                    workflow_id,
                ),
            )
            connection.execute(
                """
                UPDATE models
                SET enabled = ?, integration_status = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
                """,
                (0, "ready" if success else "failed", row["model_id"]),
            )
            if success:
                connection.execute(
                    "UPDATE comfy_workflows SET status = 'tested' WHERE id = ?",
                    (workflow_id,),
                )

    def save_test_inputs(
        self, workflow_id: str, *, prompt: str, asset_ids: list[str]
    ) -> None:
        """Keep the last test setup so refreshes and retries use the same inputs."""

        with self._database.transaction() as connection:
            connection.execute(
                """
                UPDATE comfy_workflows
                SET test_prompt = ?, test_asset_ids_json = ?,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
                """,
                (prompt, json.dumps(asset_ids), workflow_id),
            )

    def update_parameters(
        self, workflow_id: str, parameters: list[dict[str, object]]
    ) -> None:
        with self._database.transaction() as connection:
            row = connection.execute(
                "SELECT model_id FROM comfy_workflows WHERE id = ?", (workflow_id,)
            ).fetchone()
            if not row:
                return
            model = connection.execute(
                "SELECT config_json FROM models WHERE id = ?", (row["model_id"],)
            ).fetchone()
            config = json.loads(model["config_json"] or "{}") if model else {}
            config["parameters"] = parameters
            connection.execute(
                """
                UPDATE comfy_workflows
                SET parameter_schema_json = ?, status = 'untested',
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
                """,
                (json.dumps(parameters, ensure_ascii=False), workflow_id),
            )
            connection.execute(
                """
                UPDATE models
                SET config_json = ?, enabled = 0,
                    integration_status = 'testing',
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
                """,
                (json.dumps(config, ensure_ascii=False), row["model_id"]),
            )

    def update_input_catalog(
        self,
        workflow_id: str,
        input_catalog: list[dict[str, object]],
        topology: dict[str, Any] | None = None,
    ) -> None:
        with self._database.transaction() as connection:
            connection.execute(
                """
                UPDATE comfy_workflows
                SET input_catalog_json = ?,
                    topology_json = CASE
                        WHEN ? = '{}' THEN topology_json
                        ELSE ?
                    END,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
                """,
                (
                    json.dumps(input_catalog, ensure_ascii=False),
                    json.dumps(topology or {}, ensure_ascii=False),
                    json.dumps(topology or {}, ensure_ascii=False),
                    workflow_id,
                ),
            )

    def delete(self, workflow_id: str) -> bool:
        with self._database.transaction() as connection:
            row = connection.execute(
                "SELECT model_id FROM comfy_workflows WHERE id = ?",
                (workflow_id,),
            ).fetchone()
            if not row:
                return False
            model_id = str(row["model_id"])
            connection.execute(
                "DELETE FROM comfy_workflows WHERE id = ?",
                (workflow_id,),
            )
            connection.execute(
                """
                UPDATE user_preferences
                SET default_image_model_id = CASE
                        WHEN default_image_model_id = ? THEN NULL
                        ELSE default_image_model_id
                    END,
                    default_video_model_id = CASE
                        WHEN default_video_model_id = ? THEN NULL
                        ELSE default_video_model_id
                    END,
                    updated_at = CURRENT_TIMESTAMP
                WHERE user_id = 'local-user'
                """,
                (model_id, model_id),
            )
            task_count = connection.execute(
                "SELECT COUNT(*) AS count FROM generation_tasks WHERE model_id = ?",
                (model_id,),
            ).fetchone()["count"]
            if task_count or model_id.startswith("template-"):
                connection.execute(
                    """
                    UPDATE models
                    SET enabled = 0, integration_status = 'deleted',
                        updated_at = CURRENT_TIMESTAMP
                    WHERE id = ?
                    """,
                    (model_id,),
                )
            else:
                connection.execute(
                    "DELETE FROM models WHERE id = ?",
                    (model_id,),
                )
            return True


def _record(row) -> ComfyWorkflowRecord | None:
    if not row:
        return None
    return ComfyWorkflowRecord(
        id=row["id"],
        source_filename=row["source_filename"],
        name=row["name"],
        capability=row["capability"],
        status=row["status"],
        api_graph=json.loads(row["api_graph_json"]),
        bindings=json.loads(row["bindings_json"]),
        parameter_schema=json.loads(row["parameter_schema_json"] or "[]"),
        input_catalog=json.loads(row["input_catalog_json"] or "[]"),
        topology=json.loads(row["topology_json"] or "{}"),
        output_node_id=row["output_node_id"],
        model_id=row["model_id"],
        test_asset_id=row["test_asset_id"],
        test_message=row["test_message"],
        test_prompt=row["test_prompt"] or "",
        test_asset_ids=json.loads(row["test_asset_ids_json"] or "[]"),
    )
