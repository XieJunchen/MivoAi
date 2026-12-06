"""Canvas snapshot rules shared by the application and its storage adapter."""

from __future__ import annotations

from dataclasses import dataclass, field
from math import isfinite
from typing import Any


class CanvasProjectNotFound(Exception):
    pass


class InvalidCanvas(ValueError):
    pass


class CanvasConflict(Exception):
    pass


class CanvasStorageError(Exception):
    pass


@dataclass(frozen=True, slots=True)
class CanvasSnapshot:
    version: int = 1
    revision: int = 0
    nodes: list[dict[str, Any]] = field(default_factory=list)
    edges: list[dict[str, Any]] = field(default_factory=list)
    viewport: dict[str, float] = field(default_factory=lambda: {"x": 0.0, "y": 0.0, "zoom": 1.0})

    def __post_init__(self) -> None:
        if type(self.version) is not int or not 1 <= self.version <= 100:
            raise InvalidCanvas("画布版本无效")
        if type(self.revision) is not int or self.revision < 0:
            raise InvalidCanvas("画布修订号无效")
        node_ids = _unique_ids(self.nodes, 5000)
        _unique_ids(self.edges, 10000)
        nodes_by_id = {node["id"]: node for node in self.nodes}
        for node in self.nodes:
            position = node.get("position")
            if not isinstance(position, dict) or not all(
                _finite(position.get(axis)) for axis in ("x", "y")
            ):
                raise InvalidCanvas("节点坐标无效")
            data = node.get("data")
            if data is not None and not isinstance(data, dict):
                raise InvalidCanvas("节点数据无效")
            if isinstance(data, dict) and "kind" in data:
                if data.get("kind") not in {"display", "generation", "operation"}:
                    raise InvalidCanvas("卡片类型无效")
                if data.get("modality") not in {"text", "image", "video", "audio"}:
                    raise InvalidCanvas("卡片内容类型无效")
                for port_name in ("inputModalities", "outputModalities"):
                    ports = data.get(port_name)
                    if not isinstance(ports, list) or any(
                        port not in {"text", "image", "video", "audio"}
                        for port in ports
                    ) or len(ports) != len(set(ports)):
                        raise InvalidCanvas("卡片连接端口无效")
        connections = set()
        for edge in self.edges:
            source, target = edge.get("source"), edge.get("target")
            if (
                not isinstance(source, str)
                or not isinstance(target, str)
                or source not in node_ids
                or target not in node_ids
                or source == target
            ):
                raise InvalidCanvas("连线必须连接画布内两个不同节点")
            for handle in ("sourceHandle", "targetHandle"):
                if edge.get(handle) is not None and not isinstance(edge[handle], str):
                    raise InvalidCanvas("连线端口无效")
            connection = (source, target, edge.get("sourceHandle"), edge.get("targetHandle"))
            if connection in connections:
                raise InvalidCanvas("画布包含重复连线")
            connections.add(connection)
            source_data = nodes_by_id[source].get("data") or {}
            target_data = nodes_by_id[target].get("data") or {}
            source_handle = edge.get("sourceHandle")
            target_handle = edge.get("targetHandle")
            source_modalities = source_data.get("outputModalities") or []
            target_modalities = target_data.get("inputModalities") or []
            source_handle_is_valid = source_handle == "output" or (
                isinstance(source_handle, str)
                and source_handle.startswith("out:")
                and source_handle.removeprefix("out:") in source_modalities
            )
            target_handle_is_valid = target_handle == "input" or (
                isinstance(target_handle, str)
                and target_handle.startswith("in:")
                and target_handle.removeprefix("in:") in target_modalities
            )
            if source_data.get("kind") and (
                not isinstance(source_data.get("outputModalities"), list)
                or not source_handle_is_valid
            ):
                raise InvalidCanvas("连线必须使用卡片右侧输出端口")
            if target_data.get("kind") and (
                not isinstance(target_data.get("inputModalities"), list)
                or not target_handle_is_valid
            ):
                raise InvalidCanvas("连线必须使用卡片左侧输入端口")
            if source_data.get("kind") and target_data.get("kind") and not set(
                source_modalities
            ).intersection(target_modalities):
                raise InvalidCanvas("连线两端的素材类型不兼容")
        if not isinstance(self.viewport, dict) or (
            self.viewport
            and (
                not all(_finite(self.viewport.get(axis)) for axis in ("x", "y", "zoom"))
                or self.viewport["zoom"] <= 0
            )
        ):
            raise InvalidCanvas("画布视口无效")


def _unique_ids(items: list[dict[str, Any]], limit: int) -> set[str]:
    if not isinstance(items, list) or len(items) > limit:
        raise InvalidCanvas("画布节点或连线数量超出限制")
    ids = set()
    for item in items:
        item_id = item.get("id") if isinstance(item, dict) else None
        if not isinstance(item_id, str) or not item_id.strip() or item_id in ids:
            raise InvalidCanvas("画布节点或连线 ID 缺失或重复")
        ids.add(item_id)
    return ids


def _finite(value: object) -> bool:
    return type(value) in (int, float) and abs(value) <= 1e9 and isfinite(value)
