from __future__ import annotations

import json
import re
import uuid
from collections.abc import AsyncIterator
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.profile import get_or_create_master_profile
from app.db import get_db
from app.models.entities import CVVersion, Vacancy, VacancyEvent
from app.schemas.core import CVVersionRead, CVVersionUpdate
from app.services.ollama import OllamaClient, OllamaError, get_ollama_client
from app.services.pdf import render_cv_pdf
from app.services.profile_markdown import profile_json_to_markdown
from app.services.prompts import (
    CV_TAILOR_SYSTEM_PROMPT,
    JD_ANALYSIS_SYSTEM_PROMPT,
    build_cv_tailor_user_prompt,
    build_jd_analysis_user_prompt,
    extract_json_object,
)
from app.services.settings_service import get_effective_models

router = APIRouter(tags=["cv"])


class JDAnalysisResponse(BaseModel):
    vacancy_id: uuid.UUID
    model_used: str
    extracted_requirements: dict[str, Any] = Field(default_factory=dict)
    match_score: int = Field(ge=0, le=100)
    gap_analysis: dict[str, Any] = Field(default_factory=dict)


def _normalize_requirements(raw: dict[str, Any]) -> dict[str, list[str]]:
    def _str_list(val: Any) -> list[str]:
        if isinstance(val, list):
            return [str(x).strip() for x in val if str(x).strip()]
        return []

    return {
        "must_have": _str_list(raw.get("must_have")),
        "nice_to_have": _str_list(raw.get("nice_to_have")),
        "tech_stack": _str_list(raw.get("tech_stack")),
        "red_flags": _str_list(raw.get("red_flags")),
    }


def _clamp_score(raw_score: Any) -> int:
    try:
        val = int(round(float(raw_score)))
    except (TypeError, ValueError):
        return 0
    return max(0, min(100, val))


async def _next_version_number(db: AsyncSession, vacancy_id: uuid.UUID) -> int:
    stmt = select(func.max(CVVersion.version_number)).where(CVVersion.vacancy_id == vacancy_id)
    max_ver = (await db.execute(stmt)).scalar_one_or_none()
    return (max_ver or 0) + 1


def _build_tailored_record(
    parsed: dict[str, Any],
    vacancy_id: uuid.UUID,
    version_number: int,
    model_used: str,
) -> CVVersion:
    tailored_json = parsed.get("tailored_content_json")
    if not isinstance(tailored_json, dict):
        tailored_json = None

    tailored_markdown = str(parsed.get("tailored_markdown") or "").strip()
    if not tailored_markdown and tailored_json:
        tailored_markdown = profile_json_to_markdown(tailored_json)

    cover_letter = parsed.get("cover_letter")
    if cover_letter is not None:
        cover_letter = str(cover_letter).strip()

    gap_analysis = parsed.get("gap_analysis") or parsed.get("gap_analysis_json")
    if not isinstance(gap_analysis, dict):
        gap_analysis = None

    return CVVersion(
        vacancy_id=vacancy_id,
        version_number=version_number,
        model_used=model_used,
        tailored_content_json=tailored_json,
        tailored_markdown=tailored_markdown,
        cover_letter=cover_letter,
        gap_analysis_json=gap_analysis,
    )


def _sse_event(event_name: str, data: dict[str, Any]) -> str:
    return f"event: {event_name}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


@router.post("/vacancies/{vacancy_id}/analyze", response_model=JDAnalysisResponse)
async def analyze_vacancy_jd(
    vacancy_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    ollama: OllamaClient = Depends(get_ollama_client),
) -> JDAnalysisResponse:
    vacancy = await db.get(Vacancy, vacancy_id)
    if vacancy is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vacancy not found")

    master_profile = await get_or_create_master_profile(db)
    fast_model, _ = await get_effective_models(db)

    user_prompt = build_jd_analysis_user_prompt(
        title=vacancy.title,
        company=vacancy.company,
        raw_description=vacancy.raw_description,
        master_profile_json=master_profile.profile_json,
    )
    try:
        result = await ollama.chat_json(
            model=fast_model,
            system_prompt=JD_ANALYSIS_SYSTEM_PROMPT,
            user_prompt=user_prompt,
            temperature=0.1,
        )
    except OllamaError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    extracted_raw = result.get("extracted_requirements")
    if not isinstance(extracted_raw, dict):
        extracted_raw = result
    extracted = _normalize_requirements(extracted_raw)
    score = _clamp_score(result.get("match_score"))
    gap_analysis = result.get("gap_analysis") if isinstance(result.get("gap_analysis"), dict) else {}

    # Persist requirements + gap_analysis inside extracted_requirements JSONB and score on vacancy
    vacancy.extracted_requirements = {**extracted, "gap_analysis": gap_analysis}
    vacancy.match_score = score
    await db.commit()
    await db.refresh(vacancy)

    return JDAnalysisResponse(
        vacancy_id=vacancy.id,
        model_used=fast_model,
        extracted_requirements=extracted,
        match_score=score,
        gap_analysis=gap_analysis,
    )


@router.post("/vacancies/{vacancy_id}/tailor")
async def tailor_cv_for_vacancy(
    vacancy_id: uuid.UUID,
    stream: bool = Query(default=True, description="Stream generation via Server-Sent Events when true."),
    db: AsyncSession = Depends(get_db),
    ollama: OllamaClient = Depends(get_ollama_client),
) -> Any:
    """Generate a tailored CV version + cover letter using host Ollama.

    NEVER modifies master_profile.
    """
    vacancy = await db.get(Vacancy, vacancy_id)
    if vacancy is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vacancy not found")

    master_profile = await get_or_create_master_profile(db)
    _, writer_model = await get_effective_models(db)

    user_prompt = build_cv_tailor_user_prompt(
        title=vacancy.title,
        company=vacancy.company,
        raw_description=vacancy.raw_description,
        extracted_requirements=vacancy.extracted_requirements,
        master_profile_json=master_profile.profile_json,
    )

    if not stream:
        try:
            parsed = await ollama.chat_json(
                model=writer_model,
                system_prompt=CV_TAILOR_SYSTEM_PROMPT,
                user_prompt=user_prompt,
                temperature=0.2,
            )
        except OllamaError as exc:
            raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

        version_number = await _next_version_number(db, vacancy.id)
        cv_version = _build_tailored_record(parsed, vacancy.id, version_number, writer_model)
        db.add(cv_version)
        db.add(
            VacancyEvent(
                vacancy_id=vacancy.id,
                event_type="note",
                title=f"Generated tailored CV v{version_number}",
                body=f"Model: {writer_model}",
            )
        )
        await db.commit()
        await db.refresh(cv_version)
        return CVVersionRead.model_validate(cv_version)

    async def event_generator() -> AsyncIterator[str]:
        chunks: list[str] = []
        yield _sse_event("start", {"model": writer_model, "vacancy_id": str(vacancy.id)})
        try:
            async for delta in ollama.chat_stream(
                model=writer_model,
                system_prompt=CV_TAILOR_SYSTEM_PROMPT,
                user_prompt=user_prompt,
                temperature=0.2,
                json_mode=True,
            ):
                chunks.append(delta)
                yield _sse_event("chunk", {"delta": delta})

            raw_output = "".join(chunks)
            try:
                parsed = extract_json_object(raw_output)
            except ValueError:
                # Fallback if a local model outputs raw markdown instead of JSON
                parsed = {
                    "tailored_content_json": None,
                    "tailored_markdown": raw_output.strip(),
                    "cover_letter": None,
                    "gap_analysis": None,
                }

            version_number = await _next_version_number(db, vacancy.id)
            cv_version = _build_tailored_record(parsed, vacancy.id, version_number, writer_model)
            db.add(cv_version)
            db.add(
                VacancyEvent(
                    vacancy_id=vacancy.id,
                    event_type="note",
                    title=f"Generated tailored CV v{version_number}",
                    body=f"Model: {writer_model}",
                )
            )
            await db.commit()
            await db.refresh(cv_version)
            serialized = CVVersionRead.model_validate(cv_version).model_dump(mode="json")
            yield _sse_event("complete", {"cv_version": serialized})
        except OllamaError as exc:
            yield _sse_event("error", {"error": str(exc)})
        except Exception as exc:
            yield _sse_event("error", {"error": f"Tailoring failed: {exc}"})

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get("/vacancies/{vacancy_id}/cv-versions", response_model=list[CVVersionRead])
async def list_cv_versions(
    vacancy_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> list[CVVersionRead]:
    vacancy = await db.get(Vacancy, vacancy_id)
    if vacancy is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vacancy not found")
    stmt = (
        select(CVVersion)
        .where(CVVersion.vacancy_id == vacancy_id)
        .order_by(CVVersion.version_number.desc())
    )
    rows = (await db.execute(stmt)).scalars().all()
    return [CVVersionRead.model_validate(r) for r in rows]


@router.get("/cv-versions/{cv_version_id}", response_model=CVVersionRead)
async def get_cv_version(
    cv_version_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> CVVersionRead:
    cv_version = await db.get(CVVersion, cv_version_id)
    if cv_version is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="CV version not found")
    return CVVersionRead.model_validate(cv_version)


@router.patch("/cv-versions/{cv_version_id}", response_model=CVVersionRead)
async def update_cv_version(
    cv_version_id: uuid.UUID,
    payload: CVVersionUpdate,
    db: AsyncSession = Depends(get_db),
) -> CVVersionRead:
    cv_version = await db.get(CVVersion, cv_version_id)
    if cv_version is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="CV version not found")
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(cv_version, field, value)
    await db.commit()
    await db.refresh(cv_version)
    return CVVersionRead.model_validate(cv_version)


@router.delete("/cv-versions/{cv_version_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_cv_version(
    cv_version_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> Response:
    cv_version = await db.get(CVVersion, cv_version_id)
    if cv_version is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="CV version not found")
    await db.delete(cv_version)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def _safe_ascii_filename(text: str) -> str:
    slug = re.sub(r"[^A-Za-z0-9._-]+", "_", text).strip("_")
    return slug or "tailored_cv"


@router.get("/cv-versions/{cv_version_id}/pdf")
async def export_cv_pdf(
    cv_version_id: uuid.UUID,
    source: str = Query(default="auto", pattern="^(auto|json|markdown)$"),
    db: AsyncSession = Depends(get_db),
) -> Response:
    cv_version = await db.get(CVVersion, cv_version_id)
    if cv_version is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="CV version not found")

    vacancy = await db.get(Vacancy, cv_version.vacancy_id)
    doc_title = (
        f"CV - {vacancy.company} - {vacancy.title}"
        if vacancy is not None
        else f"CV v{cv_version.version_number}"
    )
    filename = _safe_ascii_filename(
        f"CV_{vacancy.company}_{vacancy.title}_v{cv_version.version_number}"
        if vacancy is not None
        else f"CV_v{cv_version.version_number}"
    )

    content_json = None if source == "markdown" else cv_version.tailored_content_json
    pdf_bytes = render_cv_pdf(
        tailored_content_json=content_json,
        tailored_markdown=cv_version.tailored_markdown,
        doc_title=doc_title,
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}.pdf"'},
    )
