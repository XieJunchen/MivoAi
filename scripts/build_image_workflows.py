"""Build the four image templates and matching ComfyUI UI documents.

Run with apps/api on PYTHONPATH. No generation is submitted by this script.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
from typing import Any

import httpx
from app.modules.workflows.converter import convert_ui_workflow
from app.modules.workflows.image_templates import standard_image_graph

ROOT = Path(__file__).resolve().parents[1]
TEMPLATES = ROOT / "apps/api/app/modules/workflows/builtin_templates"
IMAGE_SPECS = (
    ("qwen_image_2_1", False, "Qwen Image 2.1 文生图", "mivo_std_qwen_image_2_1_t2i.json"),
    ("qwen_image_2_1", True, "Qwen Image 2.1 多图参考生图", "mivo_std_qwen_image_2_1_multiref.json"),
    # Keep the existing t2i filename so startup retains its installed model ID.
    ("minimax_h3", False, "MiniMax H3 文生图", "MiniMax文生图.json"),
    ("minimax_h3", True, "MiniMax H3 多图参考生图", "mivo_std_minimax_h3_image_multiref.json"),
)
LEGACY_FINGERPRINTS = {
    "minimax_h3_image_t2i": [
        "5f9dd4240f24836b61aa331fe197bfc03e4a43f735d6902d10d77e7731a703de",
    ],
    "minimax_h3_image_multiref": [
        "600f445c3191946f0a9508f8bbc03ca6fa703a755a9b304c0fed1fed3bbdacf3",
        "b1e50fb025f2e41c45cdc0ff608de64daeffee7494ebd8c1e1f0467cd86d60a1",
    ],
    "qwen_image_2_1_t2i": [
        "a6ae4e680c1090b1eae46c62bfedee789fc72c39229f400930fc374afeb915cd",
    ],
    "qwen_image_2_1_multiref": [
        "4a9edc9dd749b16b36a4a8a874c81eb6e4a7e92559293a471d3886fec7b10b97",
        "77d3bd5988f77c5817abd352035fceaca2de40cc853f25ad3471cc2114131eb8",
    ],
}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workflow-dir", type=Path, required=True)
    parser.add_argument("--template-dir", type=Path, default=TEMPLATES)
    parser.add_argument("--comfyui-url", default="http://127.0.0.1:8000")
    parser.add_argument("--object-info", type=Path)
    args = parser.parse_args()
    if args.object_info:
        info = json.loads(args.object_info.read_text(encoding="utf-8"))
    else:
        with httpx.Client(trust_env=False, timeout=30) as client:
            response = client.get(f"{args.comfyui_url.rstrip('/')}/object_info")
            response.raise_for_status()
            info = response.json()
    for filename, document in build_image_workflows(info, args.template_dir).items():
        args.workflow_dir.mkdir(parents=True, exist_ok=True)
        _write(args.workflow_dir / filename, document)


def build_image_workflows(
    object_info: dict[str, Any], template_dir: Path = TEMPLATES,
) -> dict[str, dict[str, Any]]:
    documents = {}
    template_dir.mkdir(parents=True, exist_ok=True)
    for family, references, title, filename in IMAGE_SPECS:
        slug = f"{family}_{'multiref' if references else 't2i'}"
        if family == "minimax_h3":
            slug = f"minimax_h3_image_{'multiref' if references else 't2i'}"
        graph, parameters = standard_image_graph(family, references=references)
        document = image_workflow_document(graph, parameters, object_info, title)
        converted = convert_ui_workflow(
            document, capability="image_generation", object_info=object_info,
        )
        if converted.api_graph != graph:
            raise ValueError(f"ComfyUI 导出转换后图结构不一致 {slug}")
        manifest = {
            "slug": slug, "version": 3, "sourceFilename": filename,
            "name": title, "capability": "image_generation",
            "defaultFor": "image" if slug == "minimax_h3_image_t2i" else None,
            "replacesFingerprints": LEGACY_FINGERPRINTS.get(slug, []),
            "sourceFingerprint": hashlib.sha256(json.dumps(
                graph, ensure_ascii=False, sort_keys=True, separators=(",", ":"),
            ).encode("utf-8")).hexdigest(),
            "workflow": {
                "apiGraph": graph, "bindings": converted.bindings.to_dict(),
                "parameters": parameters, "inputCatalog": list(converted.input_catalog),
                "topology": converted.topology, "outputNodeId": converted.output_node_id,
            },
        }
        _write(template_dir / f"{slug}.json", manifest)
        documents[filename] = document
    return documents


def image_workflow_document(
    graph: dict[str, Any], parameters: list[dict[str, Any]],
    object_info: dict[str, Any], title: str,
) -> dict[str, Any]:
    """Serialize the native image nodes, including ordered V3 autogrow inputs."""

    nodes: dict[str, Any] = {}
    links: list[list[Any]] = []
    for order, (node_id, node) in enumerate(graph.items()):
        class_type = node["class_type"]
        info = object_info.get(class_type)
        if not info:
            raise ValueError(f"ComfyUI 缺少节点 {class_type}")
        definitions = {
            **info.get("input", {}).get("required", {}),
            **info.get("input", {}).get("optional", {}),
        }
        inputs = []
        widgets = []
        for field, value in node["inputs"].items():
            if field.startswith("images.image_"):
                definition = ["IMAGE", {}]
            else:
                definition = definitions.get(field)
            if not definition:
                raise ValueError(f"ComfyUI 缺少输入 {class_type}.{field}")
            kind = definition[0]
            if isinstance(kind, list):
                kind = "COMBO"
            spec = {"name": field, "type": kind, "link": None}
            if isinstance(value, list):
                link_id = len(links) + 1
                spec["link"] = link_id
                links.append([link_id, value[0], value[1], node_id, len(inputs), kind])
            else:
                spec["widget"] = {"name": field}
                widgets.append(value)
                if field == "seed":
                    widgets.append("fixed")
            inputs.append(spec)
        output_names = info.get("output_name") or info.get("output") or []
        nodes[node_id] = {
            "id": node_id, "type": class_type,
            "pos": _position(class_type, order), "size": [340, 280],
            "flags": {}, "order": order, "mode": 0,
            "inputs": inputs, "outputs": [
                {"name": name, "type": kind, "links": []}
                for name, kind in zip(output_names, info.get("output") or [], strict=True)
            ],
            "properties": {"Node name for S&R": class_type},
            "widgets_values": widgets,
        }
    for link_id, source, slot, *_ in links:
        nodes[source]["outputs"][slot]["links"].append(link_id)
    return {
        "last_node_id": max(int(node_id.rsplit(":", 1)[-1]) for node_id in nodes),
        "last_link_id": len(links), "nodes": list(nodes.values()), "links": links,
        "groups": [], "config": {}, "version": 0.4,
        "extra": {"zaojing": {
            "version": 3, "title": title, "parameters": parameters,
        }},
    }


def _position(class_type: str, order: int) -> list[int]:
    if class_type == "LoadImage":
        return [-800, 800 + (order - 4) * 320]
    if class_type in {"ResizeAndPadImage", "ImageScaleToTotalPixels"}:
        return [-400, 800 + (order - 5) * 320]
    if class_type in {"UNETLoader", "CLIPLoader", "VAELoader", "ResolutionSelector"}:
        return [-800, order * 320]
    if class_type == "KSampler":
        return [440, 0]
    if class_type == "VAEDecode":
        return [840, 0]
    if class_type == "SaveImage":
        return [1240, 0]
    return [0, (order - 4) * 320]


def _write(path: Path, value: dict[str, Any]) -> None:
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(path)


if __name__ == "__main__":
    main()
