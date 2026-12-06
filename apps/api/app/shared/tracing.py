"""Request-scoped trace identifiers and structured application log events."""

from __future__ import annotations

import json
import logging
import re
from contextvars import ContextVar

TRACE_ID_HEADER = "X-Trace-ID"
_TRACE_ID_PATTERN = re.compile(r"^[A-Za-z0-9._-]{1,128}$")
_trace_id: ContextVar[str | None] = ContextVar("trace_id", default=None)


def valid_trace_id(value: str | None) -> str | None:
    if value and _TRACE_ID_PATTERN.fullmatch(value):
        return value
    return None


def current_trace_id() -> str | None:
    return _trace_id.get()


def set_trace_id(value: str):
    return _trace_id.set(value)


def reset_trace_id(token) -> None:
    _trace_id.reset(token)


def log_event(
    logger: logging.Logger,
    level: int,
    event: str,
    **fields: object,
) -> None:
    """Write a compact one-line event without recording prompt or asset contents."""

    trace_id = current_trace_id() or "-"
    detail = json.dumps(fields, ensure_ascii=False, default=str, separators=(",", ":"))
    logger.log(level, "trace_id=%s event=%s detail=%s", trace_id, event, detail)
