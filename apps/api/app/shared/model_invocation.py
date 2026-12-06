"""Provider-neutral identity and inputs for a model execution."""

from __future__ import annotations

from dataclasses import dataclass, field

REFERENCE_MODALITIES = ("image", "video", "audio", "file")
MEDIA_CAPABILITIES = (
    "image_generation",
    "image_processing",
    "video_generation",
    "video_processing",
    "audio_processing",
    "transcription",
)


@dataclass(frozen=True, slots=True)
class ModelInvocation:
    provider_id: str
    model_id: str
    task_type: str
    prompt: str
    references: dict[str, list[str]] = field(default_factory=dict)
    parameters: dict[str, object] = field(default_factory=dict)

    def snapshot(self) -> dict[str, object]:
        return {
            "providerId": self.provider_id,
            "modelId": self.model_id,
            "taskType": self.task_type,
            "prompt": self.prompt,
            "references": self.references,
            "parameters": self.parameters,
        }
