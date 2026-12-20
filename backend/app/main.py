from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1 import (
    cv,
    health,
    integrations_hh,
    profile,
    settings as settings_router,
    vacancies,
)
from app.config import get_settings


def create_app() -> FastAPI:
    cfg = get_settings()
    app = FastAPI(
        title="JobVault API",
        version="0.1.0",
        description="Local Job Search CRM & AI CV Tailor powered by host Ollama.",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=[
            cfg.frontend_url,
            "http://localhost:3000",
            "http://127.0.0.1:3000",
        ],
        allow_origin_regex=r"^(chrome-extension|moz-extension)://.*$",
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    prefix = "/api/v1"
    app.include_router(health.router, prefix=prefix)
    app.include_router(settings_router.router, prefix=prefix)
    app.include_router(profile.router, prefix=prefix)
    app.include_router(vacancies.router, prefix=prefix)
    app.include_router(cv.router, prefix=prefix)
    app.include_router(integrations_hh.router, prefix=prefix)

    return app


app = create_app()
