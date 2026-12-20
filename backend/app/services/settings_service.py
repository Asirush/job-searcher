from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.models.entities import AppSetting

KEY_OLLAMA_FAST_MODEL = "ollama_fast_model"
KEY_OLLAMA_WRITER_MODEL = "ollama_writer_model"


async def get_effective_models(db: AsyncSession) -> tuple[str, str]:
    settings = get_settings()
    result = await db.execute(
        select(AppSetting).where(
            AppSetting.key.in_([KEY_OLLAMA_FAST_MODEL, KEY_OLLAMA_WRITER_MODEL])
        )
    )
    rows = {row.key: row.value for row in result.scalars().all()}
    fast_model = rows.get(KEY_OLLAMA_FAST_MODEL) or settings.ollama_fast_model
    writer_model = rows.get(KEY_OLLAMA_WRITER_MODEL) or settings.ollama_writer_model
    return fast_model, writer_model


async def upsert_setting(db: AsyncSession, key: str, value: str) -> None:
    existing = await db.get(AppSetting, key)
    if existing is None:
        db.add(AppSetting(key=key, value=value))
    else:
        existing.value = value
