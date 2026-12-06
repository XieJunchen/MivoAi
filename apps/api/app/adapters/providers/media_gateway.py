"""Dispatch media operations to a registered provider adapter."""

from __future__ import annotations

import logging
from collections.abc import Mapping

from app.adapters.comfyui.client import ComfyUIClient
from app.adapters.providers.volcengine import (
    VolcengineImageClient,
    VolcengineMediaAdapter,
    VolcengineVideoClient,
)
from app.modules.media_generation.ports import MediaProviderGateway as MediaAdapter
from app.shared.errors import ProviderConfigurationError
from app.shared.model_routing import MediaModelRoute
from app.shared.tracing import log_event

logger = logging.getLogger(__name__)


class MediaProviderGateway:
    """Select an adapter using the resolved provider identity."""

    def __init__(
        self,
        image_client: VolcengineImageClient | None = None,
        video_client: VolcengineVideoClient | None = None,
        comfyui_client: ComfyUIClient | None = None,
        *,
        adapters: Mapping[str, MediaAdapter] | None = None,
    ) -> None:
        self._adapters: dict[str, MediaAdapter] = {
            "comfyui": comfyui_client or ComfyUIClient(),
            "volcengine": VolcengineMediaAdapter(
                image_client or VolcengineImageClient(),
                video_client or VolcengineVideoClient(),
            ),
            **(adapters or {}),
        }

    def _adapter(self, route: MediaModelRoute) -> MediaAdapter:
        adapter = self._adapters.get(route.provider_id)
        if adapter is None:
            raise ProviderConfigurationError(
                f"Media adapter is not registered: {route.provider_id}"
            )
        log_event(
            logger,
            logging.INFO,
            "media.gateway.adapter_selected",
            provider_id=route.provider_id,
            model_id=route.id,
            model_key=route.model_key,
            adapter=type(adapter).__name__,
        )
        return adapter

    async def generate_image(
        self,
        route: MediaModelRoute,
        prompt: str,
        parameters: dict[str, object],
        input_asset_paths: list[str],
        input_asset_paths_by_parameter: dict[str, list[str]] | None = None,
    ) -> dict[str, object]:
        return await self._adapter(route).generate_image(
            route, prompt, parameters, input_asset_paths, input_asset_paths_by_parameter
        )

    async def create_video(
        self,
        route: MediaModelRoute,
        prompt: str,
        parameters: dict[str, object],
        input_asset_paths: list[str],
        input_asset_paths_by_parameter: dict[str, list[str]] | None = None,
    ) -> dict[str, object]:
        return await self._adapter(route).create_video(
            route, prompt, parameters, input_asset_paths, input_asset_paths_by_parameter
        )

    async def generate_audio(
        self,
        route: MediaModelRoute,
        prompt: str,
        parameters: dict[str, object],
        input_asset_paths: list[str],
        input_asset_paths_by_parameter: dict[str, list[str]] | None = None,
    ) -> dict[str, object]:
        return await self._adapter(route).generate_audio(
            route, prompt, parameters, input_asset_paths, input_asset_paths_by_parameter
        )

    async def generate_transcription(
        self,
        route: MediaModelRoute,
        prompt: str,
        parameters: dict[str, object],
        input_asset_paths: list[str],
        input_asset_paths_by_parameter: dict[str, list[str]] | None = None,
    ) -> dict[str, object]:
        return await self._adapter(route).generate_transcription(
            route, prompt, parameters, input_asset_paths, input_asset_paths_by_parameter
        )

    async def get_video_status(
        self, route: MediaModelRoute, provider_task_id: str
    ) -> dict[str, object]:
        return await self._adapter(route).get_video_status(route, provider_task_id)


def default_media_provider_gateway() -> MediaProviderGateway:
    return MediaProviderGateway()
