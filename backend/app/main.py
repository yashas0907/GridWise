from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app import __version__
from app.api_errors import register_exception_handlers
from app.config import get_settings
from app.routers import energy, health, optimization
from app.services import solver_pool


@asynccontextmanager
async def lifespan(_: FastAPI):
    solver_pool.warm_up()
    yield
    solver_pool.shutdown()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(title=settings.app_name, version=__version__, lifespan=lifespan)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_methods=["GET", "POST"],
        allow_headers=["*"],
    )

    register_exception_handlers(app)
    app.include_router(health.router)
    app.include_router(energy.router)
    app.include_router(optimization.router)

    @app.get("/", tags=["root"])
    def root() -> dict:
        return {
            "name": settings.app_name,
            "version": __version__,
            "description": "Energy optimization platform (prototype, simulation-based).",
            "docs": "/docs",
            "health": "/api/health",
        }

    return app


app = create_app()
