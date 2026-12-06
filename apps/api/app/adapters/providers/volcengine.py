"""Volcengine Ark chat API adapter.

Ark exposes an OpenAI-compatible Chat Completions endpoint for text and visual
understanding. The adapter normalizes its SSE chunks into the gateway event shape.
"""

from __future__ import annotations

import json
from collections.abc import AsyncIterator
from typing import Any

import httpx

from app.modules.conversations.events import CodexEvent
from app.shared.errors import AppServerError
from app.shared.model_routing import MediaModelRoute
from app.shared.semantic_parameters import dimensions_for_resolution


class VolcengineChatClient:
    """Call a user-configured Ark endpoint without exposing the API key to clients."""

    async def chat(
        self, *, api_key: str, base_url: str, model: str, message: str
    ) -> AsyncIterator[CodexEvent]:
        if not api_key:
            raise AppServerError("尚未配置火山引擎 API Key，请在模型设置中填写")
        url = base_url.rstrip("/") + "/chat/completions"
        payload = {
            "model": model,
            "messages": [{"role": "user", "content": message}],
            "stream": True,
        }
        try:
            async with (
                httpx.AsyncClient(timeout=httpx.Timeout(180.0, connect=20.0)) as client,
                client.stream(
                    "POST", url, headers={"Authorization": f"Bearer {api_key}"}, json=payload
                ) as response,
            ):
                    if response.status_code >= 400:
                        detail = (await response.aread()).decode("utf-8", errors="replace")
                        raise AppServerError(
                            f"火山引擎请求失败（{response.status_code}）：{_safe_detail(detail)}"
                        )
                    yield {"type": "meta", "provider": "volcengine", "model": model}
                    async for line in response.aiter_lines():
                        if not line.startswith("data:"):
                            continue
                        data = line[5:].strip()
                        if data == "[DONE]":
                            yield {"type": "done", "status": "completed"}
                            return
                        try:
                            chunk: dict[str, Any] = json.loads(data)
                        except json.JSONDecodeError:
                            continue
                        choices = chunk.get("choices") or []
                        delta = (choices[0].get("delta") or {}) if choices else {}
                        reasoning = delta.get("reasoning_content") or delta.get("reasoning")
                        if reasoning:
                            yield {"type": "reasoning_delta", "text": reasoning}
                        text = delta.get("content") or ""
                        if text:
                            yield {"type": "delta", "text": text}
        except httpx.HTTPError as exc:
            raise AppServerError(f"火山引擎网络请求失败：{exc}") from exc


def _safe_detail(value: str) -> str:
    try:
        parsed = json.loads(value)
        if isinstance(parsed, dict):
            error = parsed.get("error") or parsed
            return str(error.get("message") or error)[:500]
    except json.JSONDecodeError:
        pass
    return value[:500]


class VolcengineImageClient:
    """Call Ark Image Generation API and normalize URL/base64 results."""

    async def generate(
        self,
        *,
        api_key: str,
        base_url: str,
        model: str,
        prompt: str,
        parameters: dict[str, object] | None = None,
    ) -> dict[str, object]:
        payload: dict[str, object] = {
            "model": model,
            "prompt": prompt,
            "response_format": "url",
            "watermark": True,
        }
        payload.update(parameters or {})
        return await _post_json(base_url.rstrip("/") + "/images/generations", api_key, payload)


class VolcengineVideoClient:
    """Call Ark asynchronous video task APIs."""

    async def create(
        self,
        *,
        api_key: str,
        base_url: str,
        model: str,
        prompt: str,
        parameters: dict[str, object] | None = None,
    ) -> dict[str, object]:
        content: list[dict[str, object]] = [{"type": "text", "text": prompt}]
        extra = dict(parameters or {})
        extra.setdefault("model", model)
        extra.setdefault("content", content)
        return await _post_json(
            base_url.rstrip("/") + "/contents/generations/tasks", api_key, extra
        )

    async def get_status(
        self, *, api_key: str, base_url: str, provider_task_id: str
    ) -> dict[str, object]:
        url = base_url.rstrip("/") + "/contents/generations/tasks/" + provider_task_id
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(30.0, connect=10.0)) as client:
                response = await client.get(url, headers={"Authorization": f"Bearer {api_key}"})
                if response.status_code >= 400:
                    raise AppServerError(
                        f"火山引擎视频任务查询失败（{response.status_code}）：{_safe_detail(response.text)}"
                    )
                return response.json()
        except httpx.HTTPError as exc:
            raise AppServerError(f"火山引擎视频任务查询失败：{exc}") from exc


class VolcengineMediaAdapter:
    """Translate canonical media inputs into Ark parameters."""

    def __init__(
        self, image: VolcengineImageClient, video: VolcengineVideoClient
    ) -> None:
        self._image = image
        self._video = video

    async def generate_image(
        self,
        route: MediaModelRoute,
        prompt: str,
        parameters: dict[str, object],
        input_asset_paths: list[str],
        input_asset_paths_by_parameter: dict[str, list[str]] | None = None,
    ) -> dict[str, object]:
        if input_asset_paths:
            raise AppServerError("当前供应商图片接口尚不支持参考素材")
        payload = dict(parameters)
        ratio = payload.pop("aspectRatio", None)
        resolution = payload.pop("resolution", None)
        width, height = payload.pop("width", None), payload.pop("height", None)
        dimensions = dimensions_for_resolution(resolution or "2K", ratio)
        if "size" not in payload:
            if width and height:
                payload["size"] = f"{width}x{height}"
            elif dimensions:
                payload["size"] = f"{dimensions[0]}x{dimensions[1]}"
            elif resolution:
                payload["size"] = resolution
        return await self._image.generate(
            api_key=route.api_key,
            base_url=route.base_url,
            model=route.model_key,
            prompt=prompt,
            parameters=payload,
        )

    async def create_video(
        self,
        route: MediaModelRoute,
        prompt: str,
        parameters: dict[str, object],
        input_asset_paths: list[str],
        input_asset_paths_by_parameter: dict[str, list[str]] | None = None,
    ) -> dict[str, object]:
        if input_asset_paths:
            raise AppServerError("当前供应商视频接口尚不支持参考素材")
        payload = dict(parameters)
        duration = payload.pop("durationSeconds", None)
        if duration is not None:
            seconds = float(str(duration))
            if not seconds.is_integer():
                raise AppServerError("当前火山引擎视频模型需要整数秒")
            payload["duration"] = int(seconds)
        ratio = payload.pop("aspectRatio", None)
        if ratio:
            payload["ratio"] = ratio
        return await self._video.create(
            api_key=route.api_key,
            base_url=route.base_url,
            model=route.model_key,
            prompt=prompt,
            parameters=payload,
        )

    async def generate_audio(
        self,
        route: MediaModelRoute,
        prompt: str,
        parameters: dict[str, object],
        input_asset_paths: list[str],
        input_asset_paths_by_parameter: dict[str, list[str]] | None = None,
    ) -> dict[str, object]:
        raise AppServerError("当前供应商尚未接通音频处理能力")

    async def generate_transcription(
        self,
        route: MediaModelRoute,
        prompt: str,
        parameters: dict[str, object],
        input_asset_paths: list[str],
        input_asset_paths_by_parameter: dict[str, list[str]] | None = None,
    ) -> dict[str, object]:
        raise AppServerError("当前供应商尚未接通语音转写能力")

    async def get_video_status(
        self, route: MediaModelRoute, provider_task_id: str
    ) -> dict[str, object]:
        return await self._video.get_status(
            api_key=route.api_key,
            base_url=route.base_url,
            provider_task_id=provider_task_id,
        )


async def _post_json(url: str, api_key: str, payload: dict[str, object]) -> dict[str, object]:
    if not api_key:
        raise AppServerError("尚未配置火山引擎 API Key，请在模型设置中填写")
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(180.0, connect=20.0)) as client:
            response = await client.post(
                url, headers={"Authorization": f"Bearer {api_key}"}, json=payload
            )
            if response.status_code >= 400:
                raise AppServerError(
                    f"火山引擎请求失败（{response.status_code}）：{_safe_detail(response.text)}"
                )
            return response.json()
    except httpx.HTTPError as exc:
        raise AppServerError(f"火山引擎网络请求失败：{exc}") from exc
