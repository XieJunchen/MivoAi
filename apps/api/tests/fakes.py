"""Reusable integration fakes implementing the CodexClient contract."""

from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

from app.modules.conversations.events import CodexEvent


class FakeCodexClient:
    def __init__(self) -> None:
        self.running = False
        self.runtime_signature_value = "test-runtime"
        self.threads_created = 0
        self.last_attachments: list[dict[str, object]] = []

    async def start(self) -> None:
        self.running = True

    async def stop(self) -> None:
        self.running = False

    async def create_thread(
        self,
        workspace: Path | None = None,
        *,
        cwd: Path | None = None,
        shared_roots: list[Path] | None = None,
    ) -> str:
        self.threads_created += 1
        return (
            "test-thread"
            if self.threads_created == 1
            else f"test-thread-{self.threads_created}"
        )

    async def request(
        self,
        method: str,
        params: dict[str, Any] | None = None,
        timeout: float = 30,
    ) -> dict[str, Any]:
        return {"data": [], "nextCursor": None}

    async def chat(
        self,
        message: str,
        thread_id: str | None,
        workspace: Path | None = None,
        *,
        cwd: Path | None = None,
        shared_roots: list[Path] | None = None,
        attachments: list[dict[str, object]] | None = None,
    ) -> AsyncIterator[CodexEvent]:
        self.last_attachments = list(attachments or [])
        yield {
            "type": "meta",
            "threadId": thread_id or "test-thread",
            "turnId": "test-turn",
        }
        yield {"type": "reasoning_started", "text": ""}
        yield {"type": "reasoning_delta", "text": "先理解用户需求。"}
        yield {"type": "reasoning_usage", "tokens": 12}
        yield {"type": "delta", "text": message}
        yield {"type": "message_completed", "text": message}
        yield {"type": "done", "status": "completed"}

    def status(self) -> dict[str, Any]:
        return {
            "running": self.running,
            "authenticated": True,
            "version": "codex-test/0.1.0",
            "platform": "macos",
            "binary": "/test/codex",
        }

    def runtime_signature(self) -> str:
        return self.runtime_signature_value
