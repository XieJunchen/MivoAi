"""Load repository-owned workflow templates from versioned JSON files."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from app.modules.workflows.domain import WorkflowTemplate

CAPABILITIES = {
    "image_generation",
    "image_processing",
    "video_generation",
    "video_processing",
    "audio_processing",
    "transcription",
}
DEFAULT_KINDS = {"image", "video"}


class FileWorkflowTemplateSource:
    """Read self-contained template manifests from one directory."""

    def __init__(self, directory: Path) -> None:
        self._directory = directory

    def list(self) -> list[WorkflowTemplate]:
        if not self._directory.is_dir():
            return []
        templates: list[WorkflowTemplate] = []
        for path in sorted(self._directory.glob("*.json")):
            payload = json.loads(path.read_text(encoding="utf-8"))
            templates.append(_template(path, payload))
        return templates


def _template(path: Path, payload: object) -> WorkflowTemplate:
    if not isinstance(payload, dict):
        raise ValueError(f"工作流模板必须是 JSON 对象：{path.name}")
    capability = _required_text(payload, "capability")
    if capability not in CAPABILITIES:
        raise ValueError(f"未知工作流能力：{capability}")
    default_for = payload.get("defaultFor")
    if default_for not in (None, *DEFAULT_KINDS):
        raise ValueError(f"未知默认类型：{default_for}")
    workflow = _required_dict(payload, "workflow")
    aliases = payload.get("aliases")
    return WorkflowTemplate(
        slug=_required_text(payload, "slug"),
        version=int(payload.get("version") or 1),
        source_filename=_required_text(payload, "sourceFilename"),
        name=_required_text(payload, "name"),
        capability=capability,
        default_for=default_for,
        api_graph=_required_dict(workflow, "apiGraph"),
        bindings=_optional_dict(workflow.get("bindings")),
        parameter_schema=tuple(_dict_items(workflow.get("parameters"))),
        input_catalog=tuple(_dict_items(workflow.get("inputCatalog"))),
        topology=_optional_dict(workflow.get("topology")),
        output_node_id=_required_text(workflow, "outputNodeId"),
        replaces_fingerprints=tuple(payload.get("replacesFingerprints") or ()),
        aliases=tuple(
            alias.strip()
            for alias in (aliases if isinstance(aliases, list) else [])
            if isinstance(alias, str) and alias.strip()
        ),
    )


def _required_text(payload: dict[str, Any], key: str) -> str:
    value = str(payload.get(key) or "").strip()
    if not value:
        raise ValueError(f"工作流模板缺少 {key}")
    return value


def _required_dict(
    payload: dict[str, Any],
    key: str,
) -> dict[str, Any]:
    value = payload.get(key)
    if not isinstance(value, dict):
        raise ValueError(f"工作流模板缺少对象 {key}")
    return value


def _optional_dict(value: object) -> dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _dict_items(value: object) -> list[dict[str, Any]]:
    return [item for item in value or [] if isinstance(item, dict)]
