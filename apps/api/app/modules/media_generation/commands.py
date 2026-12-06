"""Application commands for media generation use cases."""

from __future__ import annotations

import math
from collections.abc import Mapping
from dataclasses import dataclass, field

from app.shared.errors import ProviderConfigurationError
from app.shared.model_invocation import (
    MEDIA_CAPABILITIES,
    REFERENCE_MODALITIES,
    ModelInvocation,
)


@dataclass(frozen=True, slots=True)
class CreateGenerationCommand(ModelInvocation):
    session_id: str | None = None
    turn_id: str | None = None
    client_request_id: str | None = None
    raw_request: dict[str, object] = field(default_factory=dict)

    @property
    def reference_asset_ids(self) -> dict[str, list[str]]:
        return {modality: self.references.get(modality, []) for modality in REFERENCE_MODALITIES}

    @property
    def input_asset_ids(self) -> list[str]:
        return self.references.get("image", [])

    @classmethod
    def from_payload(
        cls,
        payload: Mapping[str, object],
        *,
        client_request_id: str | None = None,
        raw_request: dict[str, object] | None = None,
    ) -> CreateGenerationCommand:
        provider_id = _text(payload.get("providerId"), "providerId", 80)
        model_id = _text(payload.get("modelId"), "modelId", 160)
        task_type = _text(payload.get("taskType"), "taskType", 60)
        if not provider_id or not model_id:
            raise ProviderConfigurationError("必须提供 providerId 和 modelId")
        if task_type not in MEDIA_CAPABILITIES:
            raise ProviderConfigurationError("当前不支持该媒体任务类型")
        return cls(
            provider_id=provider_id,
            model_id=model_id,
            task_type=task_type,
            prompt=_text(payload.get("prompt"), "prompt", 12000) or "",
            references=_references(payload),
            parameters=_parameters(payload.get("parameters"), task_type),
            session_id=_text(payload.get("sessionId"), "sessionId", 80),
            turn_id=_text(payload.get("turnId"), "turnId", 80),
            client_request_id=client_request_id
            or _text(payload.get("clientRequestId"), "clientRequestId", 120),
            raw_request=dict(payload) if raw_request is None else raw_request,
        )


def _text(value: object, key: str, max_length: int) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str) or len(value) > max_length:
        raise ProviderConfigurationError(f"{key} 必须是最多 {max_length} 字符的字符串")
    return value.strip()


def _references(payload: Mapping[str, object]) -> dict[str, list[str]]:
    canonical = payload.get("references")
    if canonical is None:
        canonical = {}
    if not isinstance(canonical, dict) or set(canonical).difference(REFERENCE_MODALITIES):
        raise ProviderConfigurationError("references 只接受 image、video、audio、file 分组")

    references: dict[str, list[str]] = {}
    for modality in REFERENCE_MODALITIES:
        alias = f"{modality}s"
        legacy = _asset_ids(payload.get(alias), alias)
        if modality == "image" and not legacy:
            legacy = _asset_ids(payload.get("inputAssetIds"), "inputAssetIds")
        if modality in canonical:
            ids = _asset_ids(canonical[modality], f"references.{modality}")
            if legacy and legacy != ids:
                raise ProviderConfigurationError(f"references.{modality} 与旧引用字段冲突")
        else:
            ids = legacy
        if ids:
            references[modality] = ids
    return references


def _asset_ids(value: object, key: str) -> list[str]:
    if value is None:
        return []
    if not isinstance(value, list) or len(value) > 64 or any(
        not isinstance(item, str) or not item.strip() for item in value
    ):
        raise ProviderConfigurationError(f"{key} 必须是最多 64 个素材 ID 的数组")
    return [item.strip() for item in value]


def _parameters(value: object, task_type: str) -> dict[str, object]:
    if value is None:
        return {}
    if not isinstance(value, dict):
        raise ProviderConfigurationError("parameters 必须是对象")
    parameters = dict(value)
    for key in ("prompt", "width", "height"):
        if parameters.get(key) is None:
            parameters.pop(key, None)
    duration = parameters.get("durationSeconds")
    if task_type.startswith("video_") and "duration" in parameters:
        legacy = parameters.pop("duration")
        if legacy not in (None, ""):
            if duration is not None and _seconds(legacy) != _seconds(duration):
                raise ProviderConfigurationError("durationSeconds 与旧字段 duration 冲突")
            duration = legacy
    if duration is not None:
        parameters["durationSeconds"] = _seconds(duration)
    return parameters


def _seconds(value: object) -> float:
    if isinstance(value, bool) or not isinstance(value, (str, int, float)):
        raise ProviderConfigurationError("durationSeconds 必须是有限的秒数")
    try:
        seconds = float(value)
    except (ValueError, OverflowError) as exc:
        raise ProviderConfigurationError("durationSeconds 必须是有限的秒数") from exc
    if not math.isfinite(seconds) or seconds <= 0:
        raise ProviderConfigurationError("durationSeconds 必须大于零")
    return seconds
