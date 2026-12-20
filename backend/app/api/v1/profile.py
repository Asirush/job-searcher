from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.models.entities import MasterProfile
from app.schemas.core import MasterProfilePayload, MasterProfileRead, MasterProfileUpdate
from app.services.linkedin import (
    LinkedInImportError,
    extract_linkedin_upload_text,
    parse_linkedin_profile_with_ollama,
)
from app.services.ollama import OllamaClient, OllamaError, get_ollama_client
from app.services.profile_markdown import profile_json_to_markdown
from app.services.settings_service import get_effective_models

router = APIRouter(prefix="/profile", tags=["profile"])

DEFAULT_PROFILE_ID = 1


class LinkedInImportResponse(BaseModel):
    saved: bool
    model_used: str
    profile_json: dict[str, Any]
    raw_markdown: str


def empty_profile_dict() -> dict[str, Any]:
    return MasterProfilePayload().model_dump()


async def get_or_create_master_profile(db: AsyncSession) -> MasterProfile:
    profile = await db.get(MasterProfile, DEFAULT_PROFILE_ID)
    if profile is None:
        profile = MasterProfile(
            id=DEFAULT_PROFILE_ID,
            profile_json=empty_profile_dict(),
            raw_markdown="",
            updated_at=datetime.now(timezone.utc),
        )
        db.add(profile)
        await db.commit()
        await db.refresh(profile)
    return profile


@router.get("", response_model=MasterProfileRead)
async def get_master_profile(db: AsyncSession = Depends(get_db)) -> MasterProfileRead:
    profile = await get_or_create_master_profile(db)
    return MasterProfileRead.model_validate(profile)


@router.put("", response_model=MasterProfileRead)
async def update_master_profile(
    payload: MasterProfileUpdate,
    db: AsyncSession = Depends(get_db),
) -> MasterProfileRead:
    profile = await get_or_create_master_profile(db)
    profile_dict = payload.profile_json.model_dump()
    raw_md = (
        payload.raw_markdown
        if payload.raw_markdown is not None and payload.raw_markdown.strip()
        else profile_json_to_markdown(profile_dict)
    )
    profile.profile_json = profile_dict
    profile.raw_markdown = raw_md
    profile.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(profile)
    return MasterProfileRead.model_validate(profile)


@router.post("/import", response_model=LinkedInImportResponse)
async def import_linkedin_profile(
    files: list[UploadFile] = File(...),
    preview: bool = Query(default=False, description="If true, return parsed profile without overwriting master_profile."),
    db: AsyncSession = Depends(get_db),
    ollama: OllamaClient = Depends(get_ollama_client),
) -> LinkedInImportResponse:
    """Ban-free LinkedIn profile import from Save-to-PDF or Data Export CSV/ZIP."""
    raw_files: list[tuple[str, bytes]] = []
    for upload in files:
        content = await upload.read()
        raw_files.append((upload.filename or "upload.bin", content))

    try:
        extracted_text = extract_linkedin_upload_text(raw_files)
    except LinkedInImportError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    fast_model, _ = await get_effective_models(db)
    try:
        profile_dict = await parse_linkedin_profile_with_ollama(
            raw_text=extracted_text,
            model=fast_model,
            ollama=ollama,
        )
    except OllamaError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    raw_md = profile_json_to_markdown(profile_dict)

    if not preview:
        profile = await get_or_create_master_profile(db)
        profile.profile_json = profile_dict
        profile.raw_markdown = raw_md
        profile.updated_at = datetime.now(timezone.utc)
        await db.commit()
        await db.refresh(profile)

    return LinkedInImportResponse(
        saved=not preview,
        model_used=fast_model,
        profile_json=profile_dict,
        raw_markdown=raw_md,
    )
