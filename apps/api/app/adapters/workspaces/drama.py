"""Create isolated filesystem workspaces for short-drama projects."""

from __future__ import annotations

import json
from contextlib import suppress
from dataclasses import asdict, replace
from pathlib import Path
from threading import Lock
from uuid import uuid4

from app.modules.drama.canvas import (
    CanvasConflict,
    CanvasSnapshot,
    CanvasStorageError,
)


class DramaWorkspaceManager:
    def __init__(self, root: Path) -> None:
        self._root = root.resolve()
        self._canvas_lock = Lock()

    def read_canvas(self, project_id: str) -> CanvasSnapshot:
        with self._canvas_lock:
            return self._read_snapshot(self._canvas_path(project_id))

    def save_canvas(
        self, project_id: str, canvas: CanvasSnapshot, expected_revision: int | None
    ) -> CanvasSnapshot:
        with self._canvas_lock:
            path = self._canvas_path(project_id)
            current = self._read_snapshot(path)
            if replace(canvas, revision=current.revision) == current:
                return current
            if expected_revision is not None and current.revision != expected_revision:
                raise CanvasConflict("画布已在别处更新，请重新加载后再编辑")

            saved = replace(canvas, revision=current.revision + 1)
            temporary = path.with_name(f".canvas-{uuid4().hex}.tmp")
            try:
                content = json.dumps(asdict(saved), ensure_ascii=False, allow_nan=False)
                path.parent.mkdir(parents=True, exist_ok=True)
                temporary.write_text(content, encoding="utf-8")
                temporary.replace(path)
            except (OSError, ValueError, RecursionError) as exc:
                raise CanvasStorageError("画布保存失败") from exc
            finally:
                with suppress(OSError):
                    temporary.unlink(missing_ok=True)
            return saved

    def _canvas_path(self, project_id: str) -> Path:
        return self._root / "projects" / project_id / "state" / "canvas.json"

    @staticmethod
    def _read_snapshot(path: Path) -> CanvasSnapshot:
        try:
            value = json.loads(path.read_text(encoding="utf-8"))
            return CanvasSnapshot(**value)
        except FileNotFoundError:
            return CanvasSnapshot()
        except (OSError, ValueError, TypeError, RecursionError) as exc:
            raise CanvasStorageError("画布读取失败，请检查项目快照文件") from exc

    def ensure(self, project_id: str) -> Path:
        workspace = self._root / "projects" / project_id
        for folder in (
            "story_bible",
            "scripts",
            "breakdown",
            "episode_plans",
            "reviews",
            "assets",
            "keyframes",
            "nine_grids",
            "storyboards",
            "shots",
            "audio",
            "exports",
        ):
            (workspace / folder).mkdir(parents=True, exist_ok=True)
        readme = workspace / "README.md"
        if not readme.exists():
            readme.write_text(
                "# Drama Project Workspace\n\n"
                "This directory is isolated to one short-drama project.\n",
                encoding="utf-8",
            )
        return workspace
