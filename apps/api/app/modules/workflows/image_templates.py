"""Canonical image graphs shared by repository templates and ComfyUI exports."""

from __future__ import annotations

from typing import Any

from app.shared.semantic_parameters import ASPECT_RATIO_OPTIONS

ASPECT_RATIOS = {
    "1:1": "1:1 (Square)",
    "2:3": "2:3 (Portrait Photo)",
    "3:2": "3:2 (Photo)",
    "3:4": "3:4 (Portrait Standard)",
    "4:3": "4:3 (Standard)",
    "9:16": "9:16 (Portrait Widescreen)",
    "16:9": "16:9 (Widescreen)",
    "21:9": "21:9 (Ultrawide)",
}


def standard_image_graph(
    family: str, *, references: bool,
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """Return independent graphs with ordered reference slots and explicit controls."""

    if family not in {"qwen_image_2_1", "minimax_h3"}:
        raise ValueError(f"未知图片模型系列 {family}")
    qwen = family == "qwen_image_2_1"
    capacity = (16 if qwen else 10) if references else 0
    prefix = "23" if references else "31"
    model, clip, vae = (f"{prefix}:{index}" for index in (1, 2, 3))
    encoder, negative, sampler, decoder = (
        f"{prefix}:{index}" for index in (5, 6, 7, 8)
    )
    default_mp = 1 if qwen else 4
    graph = {
        model: _node("UNETLoader", unet_name=(
            "qwen_image_2.1_int8_convrot.safetensors" if qwen
            else "minimax_h3_image_pruned_int8_convrot.safetensors"
        ), weight_dtype="default"),
        clip: _node("CLIPLoader", clip_name=(
            "qwen3vl_8b_int8_convrot.safetensors" if qwen
            else "qwen3vl_32b_minimax_h3_int8_convrot.safetensors"
        ), type="qwen_image" if qwen else "minimax", device="default"),
        vae: _node("VAELoader", vae_name=(
            "qwen_image_2.1_vae_bf16.safetensors" if qwen
            else "minimax_h3_image_vae_fp16.safetensors"
        )),
        "14": _node("ResolutionSelector", aspect_ratio=ASPECT_RATIOS["1:1"],
                    megapixels=default_mp, multiple=64),
    }
    if qwen:
        model_input = [model, 0]
        if references:
            lora = f"{prefix}:10"
            graph[lora] = _node(
                "LoraLoaderModelOnly", model=model_input,
                lora_name="qwen_image_2.1_turbo_lora_avg_rank_178_bf16.safetensors",
                strength_model=1,
            )
            model_input = [lora, 0]
        graph[encoder] = _node(
            "TextEncodeQwenImage21", clip=[clip, 0], vae=[vae, 0],
            prompt="", negative_prompt="", resolution=0,
        )
        graph[f"{prefix}:4"] = _node(
            "QwenImage21Cache", model=model_input, device="auto", dtype="default",
        )
        sampling_model = [f"{prefix}:4", 0]
        negative_conditioning = [encoder, 1]
        latent = [encoder, 2]
        if not references:
            # KSampler converts this empty latent to the loaded model's channels
            # and spatial downscale, as in the upstream Qwen 2.1 template.
            graph[f"{prefix}:9"] = _node(
                "EmptyLatentImage", width=["14", 0], height=["14", 1], batch_size=1,
            )
            latent = [f"{prefix}:9", 0]
    else:
        graph[encoder] = _node(
            "MiniMaxH3ImageConditioning", clip=[clip, 0], vae=[vae, 0],
            prompt="", width=["14", 0], height=["14", 1],
        )
        graph[negative] = _node("ConditioningZeroOut", conditioning=[encoder, 0])
        sampling_model = [model, 0]
        negative_conditioning = [negative, 0]
        latent = [encoder, 1]
    for index in range(capacity):
        loader = str(28 + index)
        graph[loader] = _node("LoadImage", image=f"reference_{index + 1}.png")
        reference = [loader, 0]
        if qwen:
            resize = str(100 + index)
            if index == 0:
                graph[resize] = _node(
                    "ResizeAndPadImage", image=reference,
                    target_width=["14", 0], target_height=["14", 1],
                    padding_color="white", interpolation="lanczos",
                )
            else:
                graph[resize] = _node(
                    "ImageScaleToTotalPixels", image=reference,
                    upscale_method="lanczos", megapixels=1, resolution_steps=32,
                )
            reference = [resize, 0]
        slot = index + 1 if qwen else index
        graph[encoder]["inputs"][f"images.image_{slot}"] = reference
    graph[sampler] = _node(
        "KSampler", model=sampling_model, positive=[encoder, 0],
        negative=negative_conditioning, latent_image=latent, seed=0,
        steps=8 if qwen and references else 25 if qwen else 6,
        cfg=1, sampler_name="euler",
        scheduler="simple", denoise=1,
    )
    graph[decoder] = _node("VAEDecode", samples=[sampler, 0], vae=[vae, 0])
    graph["9"] = _node(
        "SaveImage", images=[decoder, 0],
        filename_prefix=f"mivo/{family}_{'multiref' if references else 't2i'}",
    )
    parameters = [
        _parameter("prompt", "提示词", "string", encoder, "prompt", required=True),
        _parameter("aspectRatio", "画面比例", "string", "14", "aspect_ratio",
                   required=True, default=ASPECT_RATIOS["1:1"],
                   options=[ASPECT_RATIOS[ratio] for ratio in ASPECT_RATIO_OPTIONS]),
        _parameter("resolution", "分辨率", "number", "14", "megapixels",
                   required=True, default=default_mp,
                   options=[1, 4] if qwen else [4, 16],
                   min=1 if qwen else 4, max=4 if qwen else 16),
        _parameter("seed", "随机种子", "integer", sampler, "seed",
                   default=0, min=0, max=2**64 - 1),
    ]
    if references:
        parameters.append({
            "key": "assets", "label": "参考图片", "type": "assets",
            "assetType": "image", "required": True, "min": 1, "max": capacity,
            "bindings": [
                {"assetIndex": index, "nodeId": str(28 + index), "field": "image"}
                for index in range(capacity)
            ],
        })
    return graph, parameters


def _node(class_type: str, **inputs: Any) -> dict[str, Any]:
    return {"class_type": class_type, "inputs": inputs}


def _parameter(
    key: str, label: str, kind: str, node: str, field: str, **options: Any,
) -> dict[str, Any]:
    return {
        "key": key, "semanticKey": key, "label": label, "type": kind,
        "required": False, "bindings": [{"nodeId": node, "field": field}],
        **options,
    }
