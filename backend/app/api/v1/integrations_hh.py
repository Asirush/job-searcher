from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.profile import get_or_create_master_profile
from app.config import get_settings
from app.db import get_db
from app.models.entities import AppSetting, IntegrationToken, Vacancy, VacancyEvent
from app.schemas.core import MasterProfileRead, VacancyRead
from app.services.crypto import EncryptionError
from app.services.hh import (
    HH_PROVIDER,
    HHClient,
    HHIntegrationError,
    extract_hh_vacancy_id,
    get_hh_client,
    get_valid_hh_access_token,
    map_hh_negotiation_status,
    map_hh_resume_to_profile_json,
    map_hh_vacancy_to_fields,
    save_hh_tokens,
)
from app.services.profile_markdown import profile_json_to_markdown
from app.services.settings_service import upsert_setting

router = APIRouter(prefix="/integrations/hh", tags=["integrations-hh"])

STATE_SETTING_KEY = "hh_oauth_state"


class HHStatusResponse(BaseModel):
    configured: bool
    connected: bool
    expires_at: datetime | None = None
    hh_user_agent: str


class HHAuthUrlResponse(BaseModel):
    auth_url: str
    state: str


class HHImportVacancyRequest(BaseModel):
    url_or_id: str = Field(min_length=1)


class HHImportVacancyResponse(BaseModel):
    created: bool
    vacancy: VacancyRead


class HHSyncNegotiationsResponse(BaseModel):
    synced_count: int
    created_count: int
    updated_count: int
    vacancies: list[VacancyRead] = Field(default_factory=list)


class HHResumeSummary(BaseModel):
    id: str
    title: str
    updated_at: str | None = None


class HHImportResumeRequest(BaseModel):
    resume_id: str | None = None


@router.get("/status", response_model=HHStatusResponse)
async def hh_status(db: AsyncSession = Depends(get_db)) -> HHStatusResponse:
    cfg = get_settings()
    token = (
        await db.execute(select(IntegrationToken).where(IntegrationToken.provider == HH_PROVIDER))
    ).scalar_one_or_none()
    return HHStatusResponse(
        configured=bool(cfg.hh_client_id and cfg.hh_client_secret),
        connected=token is not None,
        expires_at=token.expires_at if token else None,
        hh_user_agent=cfg.hh_user_agent,
    )


@router.get("/auth-url", response_model=HHAuthUrlResponse)
async def hh_auth_url(
    db: AsyncSession = Depends(get_db),
    hh_client: HHClient = Depends(get_hh_client),
) -> HHAuthUrlResponse:
    try:
        auth_url, state = hh_client.build_authorize_url()
    except HHIntegrationError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    await upsert_setting(db, STATE_SETTING_KEY, state)
    await db.commit()
    return HHAuthUrlResponse(auth_url=auth_url, state=state)


@router.get("/callback")
async def hh_oauth_callback(
    code: str | None = Query(default=None),
    state: str | None = Query(default=None),
    error: str | None = Query(default=None),
    format_mode: str = Query(default="redirect", alias="format"),
    db: AsyncSession = Depends(get_db),
    hh_client: HHClient = Depends(get_hh_client),
) -> Any:
    cfg = get_settings()
    if error:
        if format_mode == "json":
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"HeadHunter OAuth error: {error}")
        return RedirectResponse(url=f"{cfg.frontend_url}/settings?hh=error&reason={error}")

    if not code:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Missing OAuth authorization code")

    stored_state = await db.get(AppSetting, STATE_SETTING_KEY)
    if stored_state is not None and state and stored_state.value != state:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid OAuth state parameter")

    try:
        token_payload = await hh_client.exchange_code(code)
        record = await save_hh_tokens(db, token_payload)
    except (HHIntegrationError, EncryptionError) as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    if stored_state is not None:
        await db.delete(stored_state)
        await db.commit()

    if format_mode == "json":
        return {"connected": True, "expires_at": record.expires_at}
    return RedirectResponse(url=f"{cfg.frontend_url}/settings?hh=connected")


@router.delete("/disconnect", status_code=status.HTTP_204_NO_CONTENT)
async def hh_disconnect(db: AsyncSession = Depends(get_db)) -> Response:
    token = (
        await db.execute(select(IntegrationToken).where(IntegrationToken.provider == HH_PROVIDER))
    ).scalar_one_or_none()
    if token is not None:
        await db.delete(token)
        await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/import-vacancy", response_model=HHImportVacancyResponse)
async def hh_import_vacancy(
    payload: HHImportVacancyRequest,
    db: AsyncSession = Depends(get_db),
    hh_client: HHClient = Depends(get_hh_client),
) -> HHImportVacancyResponse:
    try:
        hh_id = extract_hh_vacancy_id(payload.url_or_id)
        access_token = await get_valid_hh_access_token(db, hh_client, required=False)
        raw_vacancy = await hh_client.get_vacancy(hh_id, access_token=access_token)
    except (HHIntegrationError, EncryptionError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    fields = map_hh_vacancy_to_fields(raw_vacancy)
    existing = (
        await db.execute(
            select(Vacancy).where(
                Vacancy.source == "hh",
                Vacancy.external_id == fields["external_id"],
            )
        )
    ).scalar_one_or_none()

    created = existing is None
    if existing is None:
        vacancy = Vacancy(**fields, status="saved")
        db.add(vacancy)
        await db.flush()
        db.add(
            VacancyEvent(
                vacancy_id=vacancy.id,
                event_type="hh_sync",
                title="Imported from HeadHunter",
                body=f"Imported vacancy #{fields['external_id']} ({fields['company']} — {fields['title']}).",
            )
        )
    else:
        for k in ("url", "company", "title", "location", "work_format", "salary_min", "salary_max", "currency", "raw_description"):
            if fields.get(k) is not None:
                setattr(existing, k, fields[k])
        vacancy = existing
        db.add(
            VacancyEvent(
                vacancy_id=vacancy.id,
                event_type="hh_sync",
                title="Refreshed from HeadHunter",
                body=f"Updated vacancy details from hh API (#{fields['external_id']}).",
            )
        )

    await db.commit()
    await db.refresh(vacancy)
    return HHImportVacancyResponse(created=created, vacancy=VacancyRead.model_validate(vacancy))


@router.post("/sync-negotiations", response_model=HHSyncNegotiationsResponse)
async def hh_sync_negotiations(
    db: AsyncSession = Depends(get_db),
    hh_client: HHClient = Depends(get_hh_client),
) -> HHSyncNegotiationsResponse:
    try:
        access_token = await get_valid_hh_access_token(db, hh_client, required=True)
        assert access_token is not None
        first_page = await hh_client.get_negotiations(access_token, page=0, per_page=50)
    except (HHIntegrationError, EncryptionError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    items = list(first_page.get("items") or [])
    total_pages = min(int(first_page.get("pages") or 1), 10)
    for page in range(1, total_pages):
        try:
            page_data = await hh_client.get_negotiations(access_token, page=page, per_page=50)
            items.extend(page_data.get("items") or [])
        except HHIntegrationError:
            break

    created_count = 0
    updated_count = 0
    synced_vacancies: list[Vacancy] = []

    for item in items:
        if not isinstance(item, dict):
            continue
        vac_data = item.get("vacancy")
        if not isinstance(vac_data, dict) or not vac_data.get("id"):
            continue

        hh_id = str(vac_data["id"])
        state_obj = item.get("state") or {}
        state_id = state_obj.get("id")
        state_name = state_obj.get("name") or state_id or "synced"
        mapped_status = map_hh_negotiation_status(state_id)

        fields = map_hh_vacancy_to_fields(vac_data)
        existing = (
            await db.execute(
                select(Vacancy).where(Vacancy.source == "hh", Vacancy.external_id == hh_id)
            )
        ).scalar_one_or_none()

        if existing is None:
            vacancy = Vacancy(**fields, status=mapped_status)
            db.add(vacancy)
            await db.flush()
            db.add(
                VacancyEvent(
                    vacancy_id=vacancy.id,
                    event_type="hh_sync",
                    title=f"Synced HeadHunter application ({state_name})",
                    body=f"Initial sync from hh /negotiations with status '{mapped_status}'.",
                )
            )
            created_count += 1
        else:
            prev_status = existing.status
            if prev_status != mapped_status:
                existing.status = mapped_status
                db.add(
                    VacancyEvent(
                        vacancy_id=existing.id,
                        event_type="hh_sync",
                        title=f"HeadHunter status update: {prev_status} → {mapped_status}",
                        body=f"hh negotiation state: {state_name}.",
                    )
                )
            vacancy = existing
            updated_count += 1

        synced_vacancies.append(vacancy)

    await db.commit()
    for v in synced_vacancies:
        await db.refresh(v)

    return HHSyncNegotiationsResponse(
        synced_count=len(synced_vacancies),
        created_count=created_count,
        updated_count=updated_count,
        vacancies=[VacancyRead.model_validate(v) for v in synced_vacancies],
    )


@router.get("/resumes", response_model=list[HHResumeSummary])
async def hh_list_resumes(
    db: AsyncSession = Depends(get_db),
    hh_client: HHClient = Depends(get_hh_client),
) -> list[HHResumeSummary]:
    try:
        access_token = await get_valid_hh_access_token(db, hh_client, required=True)
        assert access_token is not None
        payload = await hh_client.get_resumes_mine(access_token)
    except (HHIntegrationError, EncryptionError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    return [
        HHResumeSummary(
            id=str(item.get("id", "")),
            title=item.get("title") or "Untitled Resume",
            updated_at=item.get("updated_at"),
        )
        for item in (payload.get("items") or [])
        if isinstance(item, dict) and item.get("id")
    ]


@router.post("/import-resume", response_model=MasterProfileRead)
async def hh_import_resume(
    payload: HHImportResumeRequest | None = None,
    db: AsyncSession = Depends(get_db),
    hh_client: HHClient = Depends(get_hh_client),
) -> MasterProfileRead:
    try:
        access_token = await get_valid_hh_access_token(db, hh_client, required=True)
        assert access_token is not None
        resume_id = payload.resume_id if payload else None
        if not resume_id:
            mine = await hh_client.get_resumes_mine(access_token)
            items = mine.get("items") or []
            if not items:
                raise HHIntegrationError("No resumes found on your HeadHunter account.")
            resume_id = str(items[0]["id"])
        full_resume = await hh_client.get_resume(resume_id, access_token)
    except (HHIntegrationError, EncryptionError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    profile_dict = map_hh_resume_to_profile_json(full_resume)
    profile = await get_or_create_master_profile(db)
    profile.profile_json = profile_dict
    profile.raw_markdown = profile_json_to_markdown(profile_dict)
    profile.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(profile)
    return MasterProfileRead.model_validate(profile)
