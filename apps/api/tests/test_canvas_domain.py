from __future__ import annotations

import pytest

from app.modules.drama.canvas import CanvasSnapshot, InvalidCanvas


def _node(node_id: str, kind: str, inputs: list[str], outputs: list[str]):
    return {
        "id": node_id,
        "position": {"x": 0, "y": 0},
        "type": kind,
        "data": {
            "kind": kind,
            "modality": outputs[0],
            "inputModalities": inputs,
            "outputModalities": outputs,
        },
    }


def test_canvas_accepts_matching_typed_media_ports():
    snapshot = CanvasSnapshot(
        nodes=[
            _node("image", "display", [], ["image"]),
            _node("video", "generation", ["image"], ["video"]),
        ],
        edges=[
            {
                "id": "image-video",
                "source": "image",
                "target": "video",
                "sourceHandle": "output",
                "targetHandle": "input",
            }
        ],
    )

    assert len(snapshot.edges) == 1


def test_canvas_rejects_incompatible_media_ports():
    with pytest.raises(InvalidCanvas, match="素材类型不兼容"):
        CanvasSnapshot(
            nodes=[
                _node("image", "display", [], ["image"]),
                _node("audio", "generation", ["audio"], ["audio"]),
            ],
            edges=[
                {
                    "id": "image-audio",
                    "source": "image",
                    "target": "audio",
                    "sourceHandle": "output",
                    "targetHandle": "input",
                }
            ],
        )


def test_canvas_rejects_handles_that_are_not_declared():
    with pytest.raises(InvalidCanvas, match="右侧输出端口"):
        CanvasSnapshot(
            nodes=[
                _node("image", "display", [], ["image"]),
                _node("video", "generation", ["video"], ["video"]),
            ],
            edges=[
                {
                    "id": "bad-handle",
                    "source": "image",
                    "target": "video",
                    "sourceHandle": "right",
                    "targetHandle": "left",
                }
            ],
        )
