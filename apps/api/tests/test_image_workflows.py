"""Image compilation regressions at the same entry used by media generation."""

from pathlib import Path

import pytest

from app.adapters.comfyui.client import _route_graph
from app.adapters.workflows.templates import FileWorkflowTemplateSource
from app.modules.providers.application import _public_workflow_inputs
from app.modules.workflows.converter import (
    _input_options,
    _input_value_matches,
    apply_parameter_schema,
    convert_ui_workflow,
)
from app.modules.workflows.image_templates import standard_image_graph
from app.shared.errors import ProviderConfigurationError
from app.shared.model_routing import MediaModelRoute

TEMPLATES = FileWorkflowTemplateSource(
    Path(__file__).resolve().parents[1] / "app/modules/workflows/builtin_templates",
).list()
IMAGES = [template for template in TEMPLATES if template.capability == "image_generation"]


@pytest.mark.parametrize("template", IMAGES, ids=lambda template: template.slug)
def test_image_generation_route_compiles_the_canonical_prompt_and_reference_order(template):
    qwen = template.slug.startswith("qwen")
    references = template.slug.endswith("multiref")
    asset_paths = ["人物.png", "场景.png", "道具.png"] if references else []
    route = MediaModelRoute(
        id="image-test", provider_id="comfyui", model_key="workflow:image-test",
        base_url="http://localhost:8000", api_key="",
        config={
            "kind": "comfy_workflow", "apiGraph": template.api_graph,
            "parameters": list(template.parameter_schema),
            "bindings": template.bindings, "outputNodeId": template.output_node_id,
        },
    )
    compiled = _route_graph(
        route, "保留参考图的人物与服装\n放在第二张图的场景中", {
            "aspectRatio": "16:9", "resolution": "2K", "seed": 12345,
        }, asset_paths, {"assets": asset_paths},
    )
    prefix = "23" if references else "31"
    encoder = compiled[f"{prefix}:5"]["inputs"]
    assert encoder["prompt"] == "保留参考图的人物与服装\n放在第二张图的场景中"
    assert compiled["14"]["inputs"] == {
        "aspect_ratio": "16:9 (Widescreen)", "megapixels": 4, "multiple": 64,
    }
    sampler = compiled[f"{prefix}:7"]["inputs"]
    assert sampler["seed"] == 12345
    assert sampler["steps"] == (8 if qwen and references else 25 if qwen else 6)
    assert sampler["cfg"] == 1
    assert compiled[f"{prefix}:8"]["inputs"]["samples"] == [f"{prefix}:7", 0]
    assert compiled[template.output_node_id]["inputs"]["images"] == [f"{prefix}:8", 0]
    assert "TextGenerateV2" not in {node["class_type"] for node in compiled.values()}
    if references:
        assert [compiled[str(28 + i)]["inputs"]["image"] for i in range(3)] == asset_paths
        assert "31" not in compiled
        offset = 1 if qwen else 0
        assert f"images.image_{3 + offset}" not in encoder
        if qwen:
            assert compiled["23:10"]["class_type"] == "LoraLoaderModelOnly"
            assert compiled["23:10"]["inputs"]["lora_name"] == (
                "qwen_image_2.1_turbo_lora_avg_rank_178_bf16.safetensors"
            )
            assert compiled["23:4"]["inputs"]["model"] == ["23:10", 0]
            assert sampler["latent_image"] == ["23:5", 2]
            assert encoder["resolution"] == 0
            assert encoder["images.image_1"] == ["100", 0]
            assert compiled["100"]["inputs"]["target_width"] == ["14", 0]
            assert compiled["100"]["inputs"]["target_height"] == ["14", 1]
            assert "103" not in compiled
            assert compiled["101"]["inputs"]["image"] == ["29", 0]
    # Pruning never mutates the stored template or its reference placeholders.
    if references:
        assert template.api_graph["31"]["inputs"]["image"] == "reference_4.png"


@pytest.mark.parametrize("family,capacity", [("qwen_image_2_1", 16), ("minimax_h3", 10)])
@pytest.mark.parametrize("count", [0, 1, 2, 10, 16, 17])
def test_reference_workflows_enforce_capacity_and_prune_unused_preprocessors(
    family, capacity, count,
):
    graph, schema = standard_image_graph(family, references=True)
    assets = [f"ref-{i}.png" for i in range(count)]
    if count < 1 or count > capacity:
        with pytest.raises(ProviderConfigurationError):
            apply_parameter_schema(graph, schema, values={"prompt": "测试"}, uploaded_assets=assets)
        return
    compiled = apply_parameter_schema(
        graph, schema, values={"prompt": "测试"}, uploaded_assets=assets,
    )
    loads = [node for node in compiled.values() if node["class_type"] == "LoadImage"]
    assert len(loads) == count
    for node in compiled.values():
        for value in node["inputs"].values():
            if isinstance(value, list):
                assert value[0] in compiled


@pytest.mark.parametrize("template", IMAGES, ids=lambda template: template.slug)
def test_image_models_project_only_their_declared_controls(template):
    qwen = template.slug.startswith("qwen")
    parameters, references = _public_workflow_inputs(list(template.parameter_schema))
    controls = {item["key"]: item for item in parameters}
    assert set(controls) == {"prompt", "aspectRatio", "resolution", "seed"}
    assert controls["resolution"]["options"] == (["1K", "2K"] if qwen else ["2K", "4K"])
    assert "min" not in controls["resolution"]
    assert "max" not in controls["resolution"]
    if template.slug.endswith("multiref"):
        assert references[0]["min"] == 1
        assert references[0]["max"] == (16 if qwen else 10)
    else:
        assert references == []
    unsupported = "4K" if qwen else "1K"
    with pytest.raises(ProviderConfigurationError):
        apply_parameter_schema(
            template.api_graph, list(template.parameter_schema),
            values={"prompt": "测试", "resolution": unsupported},
            uploaded_assets=["ref.png"],
        )


def test_video_resolution_projection_preserves_native_choices():
    parameters, _ = _public_workflow_inputs([{
        "key": "resolution", "type": "string", "default": "720p",
        "options": ["480p", "720p"],
    }, {
        "key": "aspectRatio", "type": "string", "default": "16:9 (Widescreen)",
        "options": ["16:9 (Widescreen)", "9:16 (Portrait Widescreen)"],
    }])
    assert parameters[0]["options"] == ["480p", "720p"]
    assert parameters[0]["default"] == "720p"
    assert parameters[1]["options"] == ["16:9", "9:16"]


@pytest.mark.parametrize("definition", [
    [["simple", "normal"], {}],
    ["COMBO", {"options": ["simple", "normal"]}],
    ["COMFY_DYNAMICCOMBO_V3", {"options": [
        {"key": "simple", "inputs": []}, {"key": "normal", "inputs": []},
    ]}],
])
def test_native_v3_and_legacy_combo_values_are_checked_consistently(definition):
    assert _input_options(definition) == ["simple", "normal"]
    assert _input_value_matches("simple", definition)
    assert not _input_value_matches("bad", definition)


def test_imported_standard_parameter_declarations_override_inference():
    schema = [{
        "key": "prompt", "label": "提示词", "type": "string", "required": True,
        "bindings": [{"nodeId": "1", "field": "text"}],
    }]
    workflow = {
        "nodes": [{"id": 1, "type": "CLIPTextEncode", "inputs": [{
            "name": "text", "type": "STRING", "widget": {"name": "text"},
        }], "widgets_values": [""]}, {"id": 2, "type": "SaveImage"}],
        "links": [], "extra": {"zaojing": {"parameters": schema}},
    }
    converted = convert_ui_workflow(workflow, capability="image_generation")
    assert list(converted.parameter_schema) == schema
    converted.parameter_schema[0]["label"] = "修改"
    assert schema[0]["label"] == "提示词"
    schema[0]["bindings"][0]["nodeId"] = "missing"
    with pytest.raises(ProviderConfigurationError):
        convert_ui_workflow(workflow, capability="image_generation")


def test_seed_inference_prefers_image_sampler_to_prompt_expansion():
    workflow = {
        "nodes": [{"id": i, "type": kind, "inputs": [{
            "name": "seed", "type": "INT", "widget": {"name": "seed"},
        }], "widgets_values": [value, "fixed"]} for i, kind, value in (
            (1, "TextGenerateV2", 55), (2, "KSampler", 123),
        )] + [{"id": 3, "type": "SaveImage"}], "links": [],
    }
    converted = convert_ui_workflow(workflow, capability="image_generation")
    assert converted.bindings.seed == {"nodeId": "2", "field": "seed"}
