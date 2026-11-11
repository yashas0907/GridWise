"""HTTP error handling shared by all routers."""

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(RequestValidationError)
    async def validation_error_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
        """Return validation problems as ``{"detail": [{"type", "loc", "msg"}, ...]}``.

        FastAPI's default response also echoes the rejected input back. That breaks for
        values that are not valid JSON (``NaN``/``Infinity``: the server itself would crash
        while building the error response) and would echo large payloads. ``loc`` already
        tells the client exactly which field is wrong, so the input is left out.
        """
        errors = [
            {"type": err["type"], "loc": list(err["loc"]), "msg": err["msg"]}
            for err in exc.errors()
        ]
        return JSONResponse(status_code=422, content={"detail": errors})
