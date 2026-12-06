"""HTTP schemas for media-generation endpoints."""

from __future__ import annotations

from pydantic import BaseModel, Field

from app.modules.media_generation.commands import CreateGenerationCommand


class GenerationCreate(BaseModel):
    """A provider-neutral media generation request."""

    provider_id: str = Field(default="volcengine", alias="providerId", max_length=80)
    model_id: str = Field(alias="modelId", max_length=160)
    task_type: str = Field(alias="taskType", max_length=60)
    prompt: str = Field(default="", max_length=12000)
    session_id: str | None = Field(default=None, alias="sessionId", max_length=80)
    turn_id: str | None = Field(default=None, alias="turnId", max_length=80)
    input_asset_ids: list[str] = Field(
        default_factory=list,
        alias="inputAssetIds",
        max_length=64,
    )
    images: list[str] = Field(default_factory=list, max_length=64)
    videos: list[str] = Field(default_factory=list, max_length=64)
    audios: list[str] = Field(default_factory=list, max_length=64)
    files: list[str] = Field(default_factory=list, max_length=64)
    references: dict[str, list[str]] = Field(default_factory=dict)
    parameters: dict[str, object] = Field(default_factory=dict)
    origin: dict[str, object] | None = None
    client_request_id: str | None = Field(
        default=None, alias="clientRequestId", max_length=120
    )

    model_config = {"populate_by_name": True}

    def to_command(self) -> CreateGenerationCommand:
        return CreateGenerationCommand.from_payload(self.model_dump(by_alias=True))


class GenerationRetryBatch(BaseModel):
    task_ids: list[str] = Field(
        alias="taskIds",
        min_length=1,
        max_length=50,
    )

    model_config = {"populate_by_name": True}
