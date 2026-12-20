from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

VacancySource = Literal["hh", "linkedin", "manual"]
WorkFormat = Literal["remote", "hybrid", "onsite"]
VacancyStatus = Literal[
    "saved",
    "tailoring",
    "applied",
    "hr_screen",
    "tech_interview",
    "final",
    "offer",
    "rejected",
    "ghosted",
]
EventType = Literal["status_change", "note", "interview", "recruiter_message", "hh_sync"]

VACANCY_STATUSES: tuple[str, ...] = (
    "saved",
    "tailoring",
    "applied",
    "hr_screen",
    "tech_interview",
    "final",
    "offer",
    "rejected",
    "ghosted",
)


# --- Health & Settings ---

class HealthResponse(BaseModel):
    status: Literal["ok", "degraded"]
    database: Literal["ok", "error"]


class OllamaModelInfo(BaseModel):
    name: str
    size: int | None = None
    modified_at: str | None = None
    digest: str | None = None


class OllamaHealthResponse(BaseModel):
    connected: bool
    base_url: str
    models: list[OllamaModelInfo] = Field(default_factory=list)
    error: str | None = None
    actionable_hint: str | None = None


class AppSettingsResponse(BaseModel):
    ollama_base_url: str
    ollama_fast_model: str
    ollama_writer_model: str
    hh_configured: bool
    hh_user_agent: str


class AppSettingsUpdate(BaseModel):
    ollama_fast_model: str | None = Field(default=None, min_length=1, max_length=255)
    ollama_writer_model: str | None = Field(default=None, min_length=1, max_length=255)


# --- Master Profile ---

class MasterProfilePayload(BaseModel):
    contact: dict[str, Any] = Field(default_factory=dict)
    summary: str = ""
    experience: list[dict[str, Any]] = Field(default_factory=list)
    skills: list[Any] = Field(default_factory=list)
    projects: list[dict[str, Any]] = Field(default_factory=list)
    education: list[dict[str, Any]] = Field(default_factory=list)
    certifications: list[dict[str, Any]] = Field(default_factory=list)
    languages: list[Any] = Field(default_factory=list)


class MasterProfileUpdate(BaseModel):
    profile_json: MasterProfilePayload
    raw_markdown: str | None = None


class MasterProfileRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    profile_json: dict[str, Any]
    raw_markdown: str
    updated_at: datetime


# --- Vacancies ---

class VacancyCreate(BaseModel):
    source: VacancySource = "manual"
    external_id: str | None = None
    url: str | None = None
    company: str = Field(min_length=1, max_length=255)
    title: str = Field(min_length=1, max_length=500)
    location: str | None = None
    work_format: WorkFormat | None = None
    salary_min: int | None = Field(default=None, ge=0)
    salary_max: int | None = Field(default=None, ge=0)
    currency: str | None = Field(default=None, max_length=16)
    raw_description: str = ""
    status: VacancyStatus = "saved"
    next_followup_at: datetime | None = None


class VacancyUpdate(BaseModel):
    url: str | None = None
    company: str | None = Field(default=None, min_length=1, max_length=255)
    title: str | None = Field(default=None, min_length=1, max_length=500)
    location: str | None = None
    work_format: WorkFormat | None = None
    salary_min: int | None = Field(default=None, ge=0)
    salary_max: int | None = Field(default=None, ge=0)
    currency: str | None = Field(default=None, max_length=16)
    raw_description: str | None = None
    extracted_requirements: dict[str, Any] | None = None
    match_score: int | None = Field(default=None, ge=0, le=100)
    status: VacancyStatus | None = None
    next_followup_at: datetime | None = None


class IngestVacancyRequest(BaseModel):
    source: VacancySource = "manual"
    external_id: str | None = None
    url: str | None = None
    company: str = Field(min_length=1, max_length=255)
    title: str = Field(min_length=1, max_length=500)
    location: str | None = None
    work_format: WorkFormat | None = None
    salary_min: int | None = Field(default=None, ge=0)
    salary_max: int | None = Field(default=None, ge=0)
    currency: str | None = Field(default=None, max_length=16)
    raw_description: str = ""


class VacancyRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    source: str
    external_id: str | None
    url: str | None
    company: str
    title: str
    location: str | None
    work_format: str | None
    salary_min: int | None
    salary_max: int | None
    currency: str | None
    raw_description: str
    extracted_requirements: dict[str, Any] | None
    match_score: int | None
    status: str
    next_followup_at: datetime | None
    created_at: datetime
    updated_at: datetime


class IngestVacancyResponse(BaseModel):
    created: bool
    vacancy: VacancyRead


# --- Events ---

class VacancyEventCreate(BaseModel):
    event_type: EventType = "note"
    title: str = Field(min_length=1, max_length=500)
    body: str | None = None
    occurred_at: datetime | None = None


class VacancyEventRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    vacancy_id: uuid.UUID
    event_type: str
    title: str
    body: str | None
    occurred_at: datetime


# --- Contacts ---

class ContactCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    role: str | None = None
    channel: str | None = None
    handle_or_email: str | None = None
    notes: str | None = None


class ContactUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    role: str | None = None
    channel: str | None = None
    handle_or_email: str | None = None
    notes: str | None = None


class ContactRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    vacancy_id: uuid.UUID
    name: str
    role: str | None
    channel: str | None
    handle_or_email: str | None
    notes: str | None
    created_at: datetime


# --- CV Versions ---

class CVVersionUpdate(BaseModel):
    tailored_content_json: dict[str, Any] | None = None
    tailored_markdown: str | None = None
    cover_letter: str | None = None
    gap_analysis_json: dict[str, Any] | None = None


class CVVersionRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    vacancy_id: uuid.UUID
    version_number: int
    model_used: str
    tailored_content_json: dict[str, Any] | None
    tailored_markdown: str
    cover_letter: str | None
    gap_analysis_json: dict[str, Any] | None
    created_at: datetime


class VacancyDetailRead(VacancyRead):
    events: list[VacancyEventRead] = Field(default_factory=list)
    contacts: list[ContactRead] = Field(default_factory=list)
    cv_versions: list[CVVersionRead] = Field(default_factory=list)


# --- Dashboard ---

class UpcomingFollowup(BaseModel):
    vacancy_id: uuid.UUID
    company: str
    title: str
    status: str
    next_followup_at: datetime


class DashboardMetricsResponse(BaseModel):
    total_vacancies: int
    by_status: dict[str, int]
    applied_or_beyond: int
    responses_received: int
    response_rate: float
    interview_rate: float
    upcoming_followups: list[UpcomingFollowup] = Field(default_factory=list)
    recent_events: list[VacancyEventRead] = Field(default_factory=list)
