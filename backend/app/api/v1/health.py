from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.schemas.core import HealthResponse, OllamaHealthResponse
from app.services.ollama import OllamaClient, get_ollama_client

router = APIRouter(prefix="/health", tags=["health"])


@router.get("", response_model=HealthResponse)
async def health_check(db: AsyncSession = Depends(get_db)) -> HealthResponse:
    try:
        await db.execute(text("SELECT 1"))
        return HealthResponse(status="ok", database="ok")
    except Exception:
        return HealthResponse(status="degraded", database="error")


@router.get("/ollama", response_model=OllamaHealthResponse)
async def ollama_health_check(
    ollama: OllamaClient = Depends(get_ollama_client),
) -> OllamaHealthResponse:
    return await ollama.check_health()
