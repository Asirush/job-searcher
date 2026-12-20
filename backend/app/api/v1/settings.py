from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.db import get_db
from app.schemas.core import AppSettingsResponse, AppSettingsUpdate
from app.services.settings_service import (
    KEY_OLLAMA_FAST_MODEL,
    KEY_OLLAMA_WRITER_MODEL,
    get_effective_models,
    upsert_setting,
)

router = APIRouter(prefix="/settings", tags=["settings"])


@router.get("", response_model=AppSettingsResponse)
async def read_settings(db: AsyncSession = Depends(get_db)) -> AppSettingsResponse:
    cfg = get_settings()
    fast_model, writer_model = await get_effective_models(db)
    return AppSettingsResponse(
        ollama_base_url=cfg.ollama_base_url,
        ollama_fast_model=fast_model,
        ollama_writer_model=writer_model,
        hh_configured=bool(cfg.hh_client_id and cfg.hh_client_secret),
        hh_user_agent=cfg.hh_user_agent,
    )


@router.put("", response_model=AppSettingsResponse)
async def update_settings(
    payload: AppSettingsUpdate,
    db: AsyncSession = Depends(get_db),
) -> AppSettingsResponse:
    if payload.ollama_fast_model is not None:
        await upsert_setting(db, KEY_OLLAMA_FAST_MODEL, payload.ollama_fast_model.strip())
    if payload.ollama_writer_model is not None:
        await upsert_setting(db, KEY_OLLAMA_WRITER_MODEL, payload.ollama_writer_model.strip())
    await db.commit()
    return await read_settings(db)
