"""Media-generation adapter used by durable drama production runs."""

from __future__ import annotations

from app.modules.media_generation import CreateGenerationCommand, GenerationService


class GenerationProductionMediaAdapter:
    """Translate a run item's canonical request into a media task."""

    def __init__(self, generation: GenerationService) -> None:
        self._generation = generation

    async def submit(self, request: dict[str, object]) -> dict[str, object]:
        return await self._generation.create(CreateGenerationCommand.from_payload(request))

    def get(self, task_id: str) -> dict[str, object]:
        return self._generation.get(task_id)
