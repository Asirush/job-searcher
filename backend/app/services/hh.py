from __future__ import annotations

import html
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import urlencode

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.models.entities import IntegrationToken
from app.services.crypto import decrypt_secret, encrypt_secret

HH_AUTH_URL = "https://hh.ru/oauth/authorize"
HH_TOKEN_URL = "https://api.hh.ru/token"
HH_API_BASE = "https://api.hh.ru"
HH_PROVIDER = "hh"


class HHIntegrationError(RuntimeError):
    """Raised when HeadHunter OAuth or API operations fail."""


def extract_hh_vacancy_id(url_or_id: str) -> str:
    raw = url_or_id.strip()
    if raw.isdigit():
        return raw
    match = re.search(r"hh\.(?:ru|kz)/vacancy/(\d+)", raw, flags=re.IGNORECASE)
    if match:
        return match.group(1)
    # Also support mobile/api URLs like api.hh.ru/vacancies/12345
    match_api = re.search(r"vacancies/(\d+)", raw, flags=re.IGNORECASE)
    if match_api:
        return match_api.group(1)
    raise HHIntegrationError(
        "Could not extract a HeadHunter vacancy ID. Provide a numeric ID or an hh.ru / hh.kz vacancy URL."
    )


def strip_html(raw_html: str | None) -> str:
    if not raw_html:
        return ""
    text = re.sub(r"<(?:br|p|div|li|tr|/p|/div|/li|/h[1-6])[^>]*>", "\n", raw_html, flags=re.IGNORECASE)
    text = re.sub(r"<[^>]+>", "", text)
    text = html.unescape(text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def map_hh_work_format(vacancy_data: dict[str, Any]) -> str | None:
    schedule = (vacancy_data.get("schedule") or {}).get("id") or ""
    work_formats = vacancy_data.get("work_format") or []
    wf_ids = {str(wf.get("id", "")).upper() for wf in work_formats if isinstance(wf, dict)}
    if "REMOTE" in wf_ids or schedule == "remote":
        return "remote"
    if "HYBRID" in wf_ids:
        return "hybrid"
    if "ON_SITE" in wf_ids or schedule in {"fullDay", "shift", "flexible"}:
        return "onsite"
    return None


def map_hh_negotiation_status(state_id: str | None) -> str:
    mapping = {
        "response": "applied",
        "invitation": "hr_screen",
        "interview": "tech_interview",
        "offer": "offer",
        "discard": "rejected",
        "discard_by_employer": "rejected",
        "discard_after_interview": "rejected",
    }
    if not state_id:
        return "applied"
    return mapping.get(state_id.lower(), "applied")


def map_hh_vacancy_to_fields(data: dict[str, Any]) -> dict[str, Any]:
    salary = data.get("salary") or {}
    employer = data.get("employer") or {}
    area = data.get("area") or {}
    key_skills = [
        s.get("name")
        for s in (data.get("key_skills") or [])
        if isinstance(s, dict) and s.get("name")
    ]
    description = strip_html(data.get("description"))
    if key_skills:
        skills_line = "Key skills: " + ", ".join(key_skills)
        description = f"{description}\n\n{skills_line}" if description else skills_line

    currency = salary.get("currency")
    if currency == "RUR":
        currency = "RUB"

    return {
        "source": "hh",
        "external_id": str(data.get("id", "")),
        "url": data.get("alternate_url") or f"https://hh.ru/vacancy/{data.get('id', '')}",
        "company": employer.get("name") or "Unknown Company",
        "title": data.get("name") or "Untitled Vacancy",
        "location": area.get("name"),
        "work_format": map_hh_work_format(data),
        "salary_min": salary.get("from"),
        "salary_max": salary.get("to"),
        "currency": currency,
        "raw_description": description,
    }


def map_hh_resume_to_profile_json(resume: dict[str, Any]) -> dict[str, Any]:
    first = (resume.get("first_name") or "").strip()
    last = (resume.get("last_name") or "").strip()
    full_name = " ".join(p for p in [first, last] if p)

    contact_dict: dict[str, Any] = {
        "full_name": full_name,
        "headline": resume.get("title") or "",
        "location": (resume.get("area") or {}).get("name") or "",
    }
    for c in resume.get("contact") or []:
        if not isinstance(c, dict):
            continue
        ctype = (c.get("type") or {}).get("id")
        val = c.get("value")
        if ctype == "email" and isinstance(val, str):
            contact_dict["email"] = val
        elif ctype in {"cell", "home", "work"} and isinstance(val, dict):
            contact_dict["phone"] = val.get("formatted") or ""
        elif ctype == "cell" and isinstance(val, str):
            contact_dict["phone"] = val

    for site in resume.get("site") or []:
        if not isinstance(site, dict):
            continue
        stype = (site.get("type") or {}).get("id")
        surl = site.get("url")
        if stype == "linkedin" and surl:
            contact_dict["linkedin"] = surl
        elif stype == "github" and surl:
            contact_dict["github"] = surl
        elif stype == "personal" and surl:
            contact_dict["website"] = surl

    experience_list: list[dict[str, Any]] = []
    for exp in resume.get("experience") or []:
        if not isinstance(exp, dict):
            continue
        desc = strip_html(exp.get("description"))
        bullets = [line.lstrip("-•* ").strip() for line in desc.splitlines() if line.strip()]
        experience_list.append(
            {
                "company": exp.get("company") or "",
                "role": exp.get("position") or "",
                "start_date": exp.get("start") or "",
                "end_date": exp.get("end") or "Present",
                "location": (exp.get("area") or {}).get("name") or "",
                "highlights": bullets,
            }
        )

    education_list: list[dict[str, Any]] = []
    edu_root = resume.get("education") or {}
    degree_level = (edu_root.get("level") or {}).get("name") or ""
    for item in edu_root.get("primary") or []:
        if not isinstance(item, dict):
            continue
        education_list.append(
            {
                "institution": item.get("name") or "",
                "degree": degree_level,
                "field": item.get("result") or item.get("organization") or "",
                "start_year": "",
                "end_year": str(item.get("year") or ""),
            }
        )

    certs: list[dict[str, Any]] = []
    for cert in resume.get("certificate") or []:
        if isinstance(cert, dict):
            certs.append(
                {
                    "name": cert.get("title") or "",
                    "issuer": cert.get("owner") or "",
                    "date": cert.get("achieved_at") or "",
                }
            )

    languages: list[dict[str, Any]] = []
    for lang in resume.get("language") or []:
        if isinstance(lang, dict):
            languages.append(
                {
                    "name": lang.get("name") or "",
                    "level": (lang.get("level") or {}).get("name") or "",
                }
            )

    skills = [str(s) for s in (resume.get("skill_set") or []) if str(s).strip()]

    return {
        "contact": contact_dict,
        "summary": strip_html(resume.get("skills")),
        "experience": experience_list,
        "skills": skills,
        "projects": [],
        "education": education_list,
        "certifications": certs,
        "languages": languages,
    }


class HHClient:
    """Official HeadHunter (hh.ru / hh.kz) API client."""

    def __init__(self) -> None:
        self.settings = get_settings()

    def _headers(self, access_token: str | None = None) -> dict[str, str]:
        headers = {
            "HH-User-Agent": self.settings.hh_user_agent,
            "User-Agent": self.settings.hh_user_agent,
            "Accept": "application/json",
        }
        if access_token:
            headers["Authorization"] = f"Bearer {access_token}"
        return headers

    def build_authorize_url(self) -> tuple[str, str]:
        if not self.settings.hh_client_id or not self.settings.hh_client_secret:
            raise HHIntegrationError(
                "HH_CLIENT_ID and HH_CLIENT_SECRET must be set in .env before connecting HeadHunter."
            )
        state = secrets.token_urlsafe(24)
        params = urlencode(
            {
                "response_type": "code",
                "client_id": self.settings.hh_client_id,
                "redirect_uri": self.settings.hh_redirect_uri,
                "state": state,
            }
        )
        return f"{HH_AUTH_URL}?{params}", state

    async def exchange_code(self, code: str) -> dict[str, Any]:
        if not self.settings.hh_client_id or not self.settings.hh_client_secret:
            raise HHIntegrationError("HH_CLIENT_ID and HH_CLIENT_SECRET are not configured.")
        data = {
            "grant_type": "authorization_code",
            "client_id": self.settings.hh_client_id,
            "client_secret": self.settings.hh_client_secret,
            "redirect_uri": self.settings.hh_redirect_uri,
            "code": code,
        }
        return await self._post_token(data)

    async def refresh_access_token(self, refresh_token: str) -> dict[str, Any]:
        data = {
            "grant_type": "refresh_token",
            "refresh_token": refresh_token,
            "client_id": self.settings.hh_client_id,
            "client_secret": self.settings.hh_client_secret,
        }
        return await self._post_token(data)

    async def _post_token(self, form_data: dict[str, str]) -> dict[str, Any]:
        try:
            async with httpx.AsyncClient(timeout=20.0) as client:
                resp = await client.post(
                    HH_TOKEN_URL,
                    data=form_data,
                    headers={
                        "HH-User-Agent": self.settings.hh_user_agent,
                        "Content-Type": "application/x-www-form-urlencoded",
                    },
                )
                resp.raise_for_status()
                return resp.json()
        except httpx.HTTPError as exc:
            raise HHIntegrationError(f"HeadHunter OAuth token request failed: {exc}") from exc

    async def get_vacancy(self, vacancy_id: str, access_token: str | None = None) -> dict[str, Any]:
        return await self._api_get(f"/vacancies/{vacancy_id}", access_token=access_token)

    async def get_negotiations(self, access_token: str, page: int = 0, per_page: int = 50) -> dict[str, Any]:
        return await self._api_get(
            "/negotiations",
            access_token=access_token,
            params={"page": page, "per_page": per_page},
        )

    async def get_resumes_mine(self, access_token: str) -> dict[str, Any]:
        return await self._api_get("/resumes/mine", access_token=access_token)

    async def get_resume(self, resume_id: str, access_token: str) -> dict[str, Any]:
        return await self._api_get(f"/resumes/{resume_id}", access_token=access_token)

    async def _api_get(
        self,
        path: str,
        access_token: str | None = None,
        params: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        url = f"{HH_API_BASE}{path}"
        try:
            async with httpx.AsyncClient(timeout=25.0) as client:
                resp = await client.get(url, headers=self._headers(access_token), params=params)
                resp.raise_for_status()
                return resp.json()
        except httpx.HTTPError as exc:
            raise HHIntegrationError(f"HeadHunter API GET {path} failed: {exc}") from exc


async def save_hh_tokens(db: AsyncSession, token_payload: dict[str, Any]) -> IntegrationToken:
    access_token = token_payload.get("access_token")
    if not access_token:
        raise HHIntegrationError("HeadHunter token response missing access_token")

    refresh_token = token_payload.get("refresh_token")
    expires_in = int(token_payload.get("expires_in") or 3600)
    expires_at = datetime.now(timezone.utc) + timedelta(seconds=expires_in)

    encrypted_access = encrypt_secret(access_token)
    encrypted_refresh = encrypt_secret(refresh_token) if refresh_token else None

    existing = (
        await db.execute(select(IntegrationToken).where(IntegrationToken.provider == HH_PROVIDER))
    ).scalar_one_or_none()
    if existing is None:
        record = IntegrationToken(
            provider=HH_PROVIDER,
            access_token=encrypted_access,
            refresh_token=encrypted_refresh,
            expires_at=expires_at,
        )
        db.add(record)
    else:
        existing.access_token = encrypted_access
        if encrypted_refresh is not None:
            existing.refresh_token = encrypted_refresh
        existing.expires_at = expires_at
        record = existing

    await db.commit()
    await db.refresh(record)
    return record


async def get_valid_hh_access_token(
    db: AsyncSession,
    hh_client: HHClient,
    required: bool = True,
) -> str | None:
    record = (
        await db.execute(select(IntegrationToken).where(IntegrationToken.provider == HH_PROVIDER))
    ).scalar_one_or_none()
    if record is None:
        if required:
            raise HHIntegrationError("HeadHunter is not connected. Authorize in Settings first.")
        return None

    now = datetime.now(timezone.utc)
    expires_at = record.expires_at
    if expires_at is not None and expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)

    if expires_at is not None and expires_at <= now + timedelta(seconds=60):
        if not record.refresh_token:
            raise HHIntegrationError("HeadHunter access token expired and no refresh token is stored.")
        decrypted_refresh = decrypt_secret(record.refresh_token)
        refreshed = await hh_client.refresh_access_token(decrypted_refresh)
        record = await save_hh_tokens(db, refreshed)

    return decrypt_secret(record.access_token)


def get_hh_client() -> HHClient:
    return HHClient()
