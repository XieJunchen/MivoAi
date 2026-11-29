"""Export configured standard workflows as portable repository templates."""

from __future__ import annotations

import argparse
import hashlib
import json
import sqlite3
from pathlib import Path

SPECS = (
    {
        "slug": "minimax_h3_image_t2i",
        "source": "MiniMax文生图.json",
        "default_for": "image",
    },
    {
        "slug": "minimax_h3_image_multiref",
        "source": "mivo_std_minimax_h3_image_multiref.json",
        "default_for": None,
    },
    {
        "slug": "minimax_h3_video_t2v",
        "source": "mivo_std_minimax_h3_video_t2v.json",
        "default_for": "video",
    },
    {
        "slug": "minimax_h3_video_flf2v",
        "source": "MiniMax首尾帧视频生成.json",
        "default_for": None,
    },
    {
        "slug": "minimax_h3_video_multiref",
        "source": "mivo_std_minimax_h3_video_multiref.json",
        "default_for": None,
    },
    {
        "slug": "audio_separation",
        "source": "mivo_std_audio_separation.json",
        "default_for": None,
    },
    {
        "slug": "video_matting_webm",
        "source": "mivo_std_video_matting.json",
        "default_for": None,
    },
)


def main() -> None:
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--database",
        type=Path,
        default=root / "apps/api/data/conversations.db",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=root / "apps/api/app/modules/workflows/builtin_templates",
    )
    args = parser.parse_args()

    connection = sqlite3.connect(args.database)
    connection.row_factory = sqlite3.Row
    args.output.mkdir(parents=True, exist_ok=True)
    try:
        for spec in SPECS:
            row = connection.execute(
                "SELECT * FROM comfy_workflows WHERE source_filename = ?",
                (spec["source"],),
            ).fetchone()
            if not row:
                raise SystemExit(f"未找到工作流：{spec['source']}")
            api_graph = json.loads(row["api_graph_json"])
            payload = {
                "slug": spec["slug"],
                "version": 1,
                "sourceFilename": row["source_filename"],
                "name": row["name"],
                "capability": row["capability"],
                "defaultFor": spec["default_for"],
                "sourceFingerprint": hashlib.sha256(
                    json.dumps(
                        api_graph,
                        ensure_ascii=False,
                        sort_keys=True,
                        separators=(",", ":"),
                    ).encode("utf-8")
                ).hexdigest(),
                "workflow": {
                    "apiGraph": api_graph,
                    "bindings": json.loads(row["bindings_json"] or "{}"),
                    "parameters": json.loads(
                        row["parameter_schema_json"] or "[]"
                    ),
                    "inputCatalog": json.loads(
                        row["input_catalog_json"] or "[]"
                    ),
                    "topology": json.loads(row["topology_json"] or "{}"),
                    "outputNodeId": row["output_node_id"],
                },
            }
            target = args.output / f"{spec['slug']}.json"
            target.write_text(
                json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
                encoding="utf-8",
            )
            print(target)
    finally:
        connection.close()


if __name__ == "__main__":
    main()
