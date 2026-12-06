"""Controlled remote media download for provider result ingestion."""

from __future__ import annotations

import logging
import time
from pathlib import Path

import httpx

from app.shared.errors import AppServerError
from app.shared.tracing import TRACE_ID_HEADER, current_trace_id, log_event

logger = logging.getLogger(__name__)


class HttpAssetFetcher:
    """Download a provider result into a path chosen by the platform."""

    def __init__(self, *, comfyui_url: str) -> None:
        self._comfyui_origin = _origin(httpx.URL(comfyui_url))

    async def fetch(
        self, url: str, destination: Path
    ) -> tuple[str, int, str | None]:
        target = httpx.URL(url)
        direct = _origin(target) == self._comfyui_origin
        trace_id = current_trace_id()
        started_at = time.perf_counter()
        try:
            async with httpx.AsyncClient(
                timeout=httpx.Timeout(180.0, connect=20.0),
                trust_env=not direct,
                headers={TRACE_ID_HEADER: trace_id} if direct and trace_id else None,
            ) as client:
                response = await client.get(url)
                response.raise_for_status()
                destination.parent.mkdir(parents=True, exist_ok=True)
                destination.write_bytes(response.content)
                log_event(
                    logger,
                    logging.INFO,
                    "asset.download.completed",
                    host=target.host,
                    status=response.status_code,
                    response_bytes=len(response.content),
                    duration_ms=round((time.perf_counter() - started_at) * 1000, 2),
                )
                return (
                    str(destination),
                    len(response.content),
                    response.headers.get("content-type"),
                )
        except httpx.HTTPError as exc:
            raise AppServerError(f"素材下载失败：{exc}") from exc


def _origin(url: httpx.URL) -> tuple[str, str, int | None]:
    return url.scheme, url.host, url.port
