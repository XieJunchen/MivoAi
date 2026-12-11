"""HTTP schemas for conversation endpoints."""

from __future__ import annotations

from pydantic import BaseModel, Field, model_validator

from app.modules.conversations.commands import SendMessageCommand


class ConversationCreate(BaseModel):
    project_id: str | None = Field(
        default=None,
        alias="projectId",
        max_length=80,
    )
    episode_id: str | None = Field(
        default=None,
        alias="episodeId",
        max_length=80,
    )
    scope: str | None = Field(default=None, max_length=40)

    model_config = {"populate_by_name": True}


class MessageCreate(BaseModel):
    """Validated payload submitted by the browser for a new Agent turn."""

    message: str = Field(default="", max_length=8000)
    clientMessageId: str = Field(min_length=1, max_length=100)
    assetIds: list[str] = Field(default_factory=list, max_length=20)
    providerId: str = Field(default="codex_local", max_length=80)
    modelId: str | None = Field(default=None, max_length=160)
    projectId: str | None = Field(default=None, max_length=100)

    @model_validator(mode="after")
    def require_message_or_attachment(self):
        """Allow attachment-only turns while rejecting empty submissions."""

        self.message = self.message.strip()
        self.assetIds = list(
            dict.fromkeys(
                asset_id.strip() for asset_id in self.assetIds if asset_id.strip()
            )
        )
        if not self.message and not self.assetIds:
            raise ValueError("消息或附件不能为空")
        return self

    def to_command(self) -> SendMessageCommand:
        return SendMessageCommand(
            message=self.message,
            client_message_id=self.clientMessageId,
            provider_id=self.providerId,
            model_id=self.modelId,
            asset_ids=tuple(self.assetIds),
            creative_project_id=self.projectId,
            raw_request=self.model_dump(by_alias=True),
        )


class LegacyChatRequest(BaseModel):
    """Schema retained only so the removed legacy endpoint still validates input."""

    message: str = Field(min_length=1, max_length=8000)
    thread_id: str | None = None
