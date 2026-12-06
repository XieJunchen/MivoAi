"""Map internal exceptions to stable HTTP responses."""

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from app.modules.drama.canvas import (
    CanvasConflict,
    CanvasProjectNotFound,
    CanvasStorageError,
    InvalidCanvas,
)
from app.shared.errors import (
    AppServerError,
    ConversationBusyError,
    ConversationNotFoundError,
    DuplicateSubmissionError,
    ProviderConfigurationError,
)


def register_exception_handlers(api: FastAPI) -> None:
    """Keep HTTP status policy at the transport boundary, outside services."""

    @api.exception_handler(CanvasProjectNotFound)
    async def canvas_not_found(_: Request, exc: CanvasProjectNotFound) -> JSONResponse:
        return JSONResponse({"detail": str(exc)}, status_code=404)

    @api.exception_handler(InvalidCanvas)
    async def invalid_canvas(_: Request, exc: InvalidCanvas) -> JSONResponse:
        return JSONResponse({"detail": str(exc)}, status_code=422)

    @api.exception_handler(CanvasConflict)
    async def canvas_conflict(_: Request, exc: CanvasConflict) -> JSONResponse:
        return JSONResponse({"detail": str(exc)}, status_code=409)

    @api.exception_handler(CanvasStorageError)
    async def canvas_storage_error(_: Request, exc: CanvasStorageError) -> JSONResponse:
        return JSONResponse({"detail": str(exc)}, status_code=500)

    @api.exception_handler(ConversationNotFoundError)
    async def not_found(_: Request, exc: ConversationNotFoundError) -> JSONResponse:
        return JSONResponse({"detail": str(exc)}, status_code=404)

    @api.exception_handler(ConversationBusyError)
    async def conversation_busy(
        _: Request, exc: ConversationBusyError
    ) -> JSONResponse:
        return JSONResponse({"detail": str(exc)}, status_code=409)

    @api.exception_handler(DuplicateSubmissionError)
    async def duplicate_submission(
        _: Request, exc: DuplicateSubmissionError
    ) -> JSONResponse:
        return JSONResponse({"detail": str(exc)}, status_code=409)

    @api.exception_handler(AppServerError)
    async def app_server_failure(_: Request, exc: AppServerError) -> JSONResponse:
        return JSONResponse({"detail": str(exc)}, status_code=502)

    @api.exception_handler(ProviderConfigurationError)
    async def provider_configuration_failure(
        _: Request, exc: ProviderConfigurationError
    ) -> JSONResponse:
        return JSONResponse({"detail": str(exc)}, status_code=400)
