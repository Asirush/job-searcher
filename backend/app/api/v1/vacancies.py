from __future__ import annotations

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.db import get_db
from app.models.entities import Contact, Vacancy, VacancyEvent
from app.schemas.core import (
    VACANCY_STATUSES,
    ContactCreate,
    ContactRead,
    ContactUpdate,
    DashboardMetricsResponse,
    IngestVacancyRequest,
    IngestVacancyResponse,
    UpcomingFollowup,
    VacancyCreate,
    VacancyDetailRead,
    VacancyEventCreate,
    VacancyEventRead,
    VacancyRead,
    VacancyStatus,
    VacancyUpdate,
)

router = APIRouter(tags=["vacancies"])


@router.post("/ingest", response_model=IngestVacancyResponse, status_code=status.HTTP_201_CREATED)
async def ingest_vacancy(
    payload: IngestVacancyRequest,
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> IngestVacancyResponse:
    """Unified ingestion endpoint for the browser clipper and quick capture."""
    existing: Vacancy | None = None
    if payload.external_id:
        stmt = select(Vacancy).where(
            Vacancy.source == payload.source,
            Vacancy.external_id == payload.external_id,
        )
        existing = (await db.execute(stmt)).scalar_one_or_none()

    if existing is not None:
        # Enrich missing fields without overwriting user progress or status
        if payload.url and not existing.url:
            existing.url = payload.url
        if payload.location and not existing.location:
            existing.location = payload.location
        if payload.work_format and not existing.work_format:
            existing.work_format = payload.work_format
        if payload.salary_min is not None and existing.salary_min is None:
            existing.salary_min = payload.salary_min
        if payload.salary_max is not None and existing.salary_max is None:
            existing.salary_max = payload.salary_max
        if payload.currency and not existing.currency:
            existing.currency = payload.currency
        if payload.raw_description and len(payload.raw_description) > len(existing.raw_description):
            existing.raw_description = payload.raw_description
        await db.commit()
        await db.refresh(existing)
        response.status_code = status.HTTP_200_OK
        return IngestVacancyResponse(created=False, vacancy=VacancyRead.model_validate(existing))

    vacancy = Vacancy(
        source=payload.source,
        external_id=payload.external_id,
        url=payload.url,
        company=payload.company.strip(),
        title=payload.title.strip(),
        location=payload.location,
        work_format=payload.work_format,
        salary_min=payload.salary_min,
        salary_max=payload.salary_max,
        currency=payload.currency,
        raw_description=payload.raw_description,
        status="saved",
    )
    db.add(vacancy)
    await db.flush()

    db.add(
        VacancyEvent(
            vacancy_id=vacancy.id,
            event_type="note",
            title=f"Captured from {payload.source}",
            body=f"Vacancy ingested: {vacancy.title} at {vacancy.company}.",
        )
    )
    await db.commit()
    await db.refresh(vacancy)
    return IngestVacancyResponse(created=True, vacancy=VacancyRead.model_validate(vacancy))


@router.get("/vacancies", response_model=list[VacancyRead])
async def list_vacancies(
    status_filter: VacancyStatus | None = Query(default=None, alias="status"),
    source: str | None = Query(default=None),
    work_format: str | None = Query(default=None),
    min_score: int | None = Query(default=None, ge=0, le=100),
    search: str | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> list[VacancyRead]:
    stmt = select(Vacancy).order_by(Vacancy.updated_at.desc(), Vacancy.created_at.desc())
    if status_filter:
        stmt = stmt.where(Vacancy.status == status_filter)
    if source:
        stmt = stmt.where(Vacancy.source == source)
    if work_format:
        stmt = stmt.where(Vacancy.work_format == work_format)
    if min_score is not None:
        stmt = stmt.where(Vacancy.match_score.is_not(None), Vacancy.match_score >= min_score)
    if search:
        pattern = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                Vacancy.title.ilike(pattern),
                Vacancy.company.ilike(pattern),
                Vacancy.location.ilike(pattern),
            )
        )
    rows = (await db.execute(stmt)).scalars().all()
    return [VacancyRead.model_validate(v) for v in rows]


@router.post("/vacancies", response_model=VacancyRead, status_code=status.HTTP_201_CREATED)
async def create_vacancy(
    payload: VacancyCreate,
    db: AsyncSession = Depends(get_db),
) -> VacancyRead:
    if payload.external_id:
        dup = (
            await db.execute(
                select(Vacancy).where(
                    Vacancy.source == payload.source,
                    Vacancy.external_id == payload.external_id,
                )
            )
        ).scalar_one_or_none()
        if dup is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Vacancy with source='{payload.source}' and external_id='{payload.external_id}' already exists.",
            )

    vacancy = Vacancy(**payload.model_dump())
    db.add(vacancy)
    await db.flush()
    db.add(
        VacancyEvent(
            vacancy_id=vacancy.id,
            event_type="status_change",
            title=f"Created in status: {vacancy.status}",
            body=f"Added {vacancy.title} at {vacancy.company}.",
        )
    )
    await db.commit()
    await db.refresh(vacancy)
    return VacancyRead.model_validate(vacancy)


@router.get("/vacancies/{vacancy_id}", response_model=VacancyDetailRead)
async def get_vacancy(
    vacancy_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> VacancyDetailRead:
    stmt = (
        select(Vacancy)
        .options(
            selectinload(Vacancy.events),
            selectinload(Vacancy.contacts),
            selectinload(Vacancy.cv_versions),
        )
        .where(Vacancy.id == vacancy_id)
    )
    vacancy = (await db.execute(stmt)).scalar_one_or_none()
    if vacancy is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vacancy not found")
    return VacancyDetailRead.model_validate(vacancy)


@router.patch("/vacancies/{vacancy_id}", response_model=VacancyRead)
async def update_vacancy(
    vacancy_id: uuid.UUID,
    payload: VacancyUpdate,
    db: AsyncSession = Depends(get_db),
) -> VacancyRead:
    vacancy = await db.get(Vacancy, vacancy_id)
    if vacancy is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vacancy not found")

    updates = payload.model_dump(exclude_unset=True)
    previous_status = vacancy.status
    new_status = updates.get("status")

    for field, value in updates.items():
        setattr(vacancy, field, value)

    if new_status is not None and new_status != previous_status:
        db.add(
            VacancyEvent(
                vacancy_id=vacancy.id,
                event_type="status_change",
                title=f"Status changed: {previous_status} → {new_status}",
                body=f"Moved from '{previous_status}' to '{new_status}'.",
            )
        )

    await db.commit()
    await db.refresh(vacancy)
    return VacancyRead.model_validate(vacancy)


@router.delete("/vacancies/{vacancy_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_vacancy(
    vacancy_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> Response:
    vacancy = await db.get(Vacancy, vacancy_id)
    if vacancy is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vacancy not found")
    await db.delete(vacancy)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Vacancy Events ---

@router.get("/vacancies/{vacancy_id}/events", response_model=list[VacancyEventRead])
async def list_events(
    vacancy_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> list[VacancyEventRead]:
    vacancy = await db.get(Vacancy, vacancy_id)
    if vacancy is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vacancy not found")
    stmt = (
        select(VacancyEvent)
        .where(VacancyEvent.vacancy_id == vacancy_id)
        .order_by(VacancyEvent.occurred_at.desc())
    )
    rows = (await db.execute(stmt)).scalars().all()
    return [VacancyEventRead.model_validate(e) for e in rows]


@router.post(
    "/vacancies/{vacancy_id}/events",
    response_model=VacancyEventRead,
    status_code=status.HTTP_201_CREATED,
)
async def create_event(
    vacancy_id: uuid.UUID,
    payload: VacancyEventCreate,
    db: AsyncSession = Depends(get_db),
) -> VacancyEventRead:
    vacancy = await db.get(Vacancy, vacancy_id)
    if vacancy is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vacancy not found")
    event = VacancyEvent(
        vacancy_id=vacancy_id,
        event_type=payload.event_type,
        title=payload.title,
        body=payload.body,
        occurred_at=payload.occurred_at or datetime.now(timezone.utc),
    )
    db.add(event)
    await db.commit()
    await db.refresh(event)
    return VacancyEventRead.model_validate(event)


@router.delete("/events/{event_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_event(
    event_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> Response:
    event = await db.get(VacancyEvent, event_id)
    if event is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Event not found")
    await db.delete(event)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Contacts ---

@router.get("/vacancies/{vacancy_id}/contacts", response_model=list[ContactRead])
async def list_contacts(
    vacancy_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> list[ContactRead]:
    vacancy = await db.get(Vacancy, vacancy_id)
    if vacancy is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vacancy not found")
    stmt = (
        select(Contact)
        .where(Contact.vacancy_id == vacancy_id)
        .order_by(Contact.created_at.desc())
    )
    rows = (await db.execute(stmt)).scalars().all()
    return [ContactRead.model_validate(c) for c in rows]


@router.post(
    "/vacancies/{vacancy_id}/contacts",
    response_model=ContactRead,
    status_code=status.HTTP_201_CREATED,
)
async def create_contact(
    vacancy_id: uuid.UUID,
    payload: ContactCreate,
    db: AsyncSession = Depends(get_db),
) -> ContactRead:
    vacancy = await db.get(Vacancy, vacancy_id)
    if vacancy is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vacancy not found")
    contact = Contact(vacancy_id=vacancy_id, **payload.model_dump())
    db.add(contact)
    await db.commit()
    await db.refresh(contact)
    return ContactRead.model_validate(contact)


@router.patch("/contacts/{contact_id}", response_model=ContactRead)
async def update_contact(
    contact_id: uuid.UUID,
    payload: ContactUpdate,
    db: AsyncSession = Depends(get_db),
) -> ContactRead:
    contact = await db.get(Contact, contact_id)
    if contact is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Contact not found")
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(contact, field, value)
    await db.commit()
    await db.refresh(contact)
    return ContactRead.model_validate(contact)


@router.delete("/contacts/{contact_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_contact(
    contact_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
) -> Response:
    contact = await db.get(Contact, contact_id)
    if contact is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Contact not found")
    await db.delete(contact)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Dashboard Metrics ---

@router.get("/dashboard/metrics", response_model=DashboardMetricsResponse)
async def get_dashboard_metrics(
    db: AsyncSession = Depends(get_db),
) -> DashboardMetricsResponse:
    vacancies = (await db.execute(select(Vacancy))).scalars().all()
    by_status: dict[str, int] = {s: 0 for s in VACANCY_STATUSES}
    for v in vacancies:
        by_status[v.status] = by_status.get(v.status, 0) + 1

    applied_stages = {"applied", "hr_screen", "tech_interview", "final", "offer", "rejected", "ghosted"}
    response_stages = {"hr_screen", "tech_interview", "final", "offer", "rejected"}
    interview_stages = {"hr_screen", "tech_interview", "final", "offer"}

    applied_or_beyond = sum(by_status.get(s, 0) for s in applied_stages)
    responses_received = sum(by_status.get(s, 0) for s in response_stages)
    interviews = sum(by_status.get(s, 0) for s in interview_stages)

    response_rate = round((responses_received / applied_or_beyond) * 100, 1) if applied_or_beyond else 0.0
    interview_rate = round((interviews / applied_or_beyond) * 100, 1) if applied_or_beyond else 0.0

    followups_stmt = (
        select(Vacancy)
        .where(
            Vacancy.next_followup_at.is_not(None),
            Vacancy.status.notin_(["rejected", "ghosted", "offer"]),
        )
        .order_by(Vacancy.next_followup_at.asc())
        .limit(10)
    )
    followups = (await db.execute(followups_stmt)).scalars().all()

    events_stmt = select(VacancyEvent).order_by(VacancyEvent.occurred_at.desc()).limit(10)
    recent_events = (await db.execute(events_stmt)).scalars().all()

    return DashboardMetricsResponse(
        total_vacancies=len(vacancies),
        by_status=by_status,
        applied_or_beyond=applied_or_beyond,
        responses_received=responses_received,
        response_rate=response_rate,
        interview_rate=interview_rate,
        upcoming_followups=[
            UpcomingFollowup(
                vacancy_id=v.id,
                company=v.company,
                title=v.title,
                status=v.status,
                next_followup_at=v.next_followup_at,  # type: ignore[arg-type]
            )
            for v in followups
            if v.next_followup_at is not None
        ],
        recent_events=[VacancyEventRead.model_validate(e) for e in recent_events],
    )
