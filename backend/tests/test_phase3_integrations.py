from __future__ import annotations

import io
import zipfile
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.models.entities import IntegrationToken
from app.services.crypto import decrypt_secret, encrypt_secret
from app.services.hh import HHClient, extract_hh_vacancy_id, save_hh_tokens
from app.services.ollama import OllamaClient
from app.services.pdf import render_cv_pdf


def test_fernet_roundtrip() -> None:
    encrypted = encrypt_secret("super-secret-hh-token")
    assert encrypted != "super-secret-hh-token"
    assert decrypt_secret(encrypted) == "super-secret-hh-token"


def test_extract_hh_vacancy_id_variants() -> None:
    assert extract_hh_vacancy_id("12345678") == "12345678"
    assert extract_hh_vacancy_id("https://hh.ru/vacancy/98765432?from=vacancy_search") == "98765432"
    assert extract_hh_vacancy_id("https://almaty.hh.kz/vacancy/55443322") == "55443322"


@pytest.mark.asyncio
async def test_hh_oauth_import_sync_and_resume(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("HH_CLIENT_ID", "test-hh-client")
    monkeypatch.setenv("HH_CLIENT_SECRET", "test-hh-secret")
    monkeypatch.setenv("HH_USER_AGENT", "JobVaultTest/1.0 (test@local)")
    get_settings.cache_clear()

    # 1. Generate OAuth authorize URL
    auth_resp = await client.get("/api/v1/integrations/hh/auth-url")
    assert auth_resp.status_code == 200
    auth_data = auth_resp.json()
    assert "https://hh.ru/oauth/authorize" in auth_data["auth_url"]
    assert "client_id=test-hh-client" in auth_data["auth_url"]
    state = auth_data["state"]

    # 2. Mock hh token exchange + API responses
    async def fake_exchange_code(self: HHClient, code: str) -> dict[str, Any]:
        assert code == "auth-code-123"
        return {
            "access_token": "hh-access-token-abc",
            "refresh_token": "hh-refresh-token-xyz",
            "expires_in": 3600,
        }

    async def fake_refresh(self: HHClient, refresh_token: str) -> dict[str, Any]:
        assert refresh_token == "hh-refresh-token-xyz"
        return {
            "access_token": "hh-refreshed-access-token",
            "refresh_token": "hh-refresh-token-xyz2",
            "expires_in": 3600,
        }

    async def fake_get_vacancy(
        self: HHClient, vacancy_id: str, access_token: str | None = None
    ) -> dict[str, Any]:
        return {
            "id": vacancy_id,
            "name": "Lead Python Backend Engineer",
            "alternate_url": f"https://hh.kz/vacancy/{vacancy_id}",
            "employer": {"name": "Kolesa Group"},
            "area": {"name": "Almaty"},
            "schedule": {"id": "remote"},
            "salary": {"from": 2000000, "to": 3000000, "currency": "KZT"},
            "description": "<p>Build scalable <b>FastAPI</b> services.</p>",
            "key_skills": [{"name": "Python"}, {"name": "PostgreSQL"}],
        }

    async def fake_get_negotiations(
        self: HHClient, access_token: str, page: int = 0, per_page: int = 50
    ) -> dict[str, Any]:
        assert access_token in {"hh-access-token-abc", "hh-refreshed-access-token"}
        return {
            "pages": 1,
            "items": [
                {
                    "state": {"id": "invitation", "name": "Приглашение"},
                    "vacancy": {
                        "id": "88990011",
                        "name": "Backend Engineer",
                        "alternate_url": "https://hh.ru/vacancy/88990011",
                        "employer": {"name": "Yandex Cloud"},
                        "area": {"name": "Moscow"},
                        "schedule": {"id": "remote"},
                        "salary": {"from": 350000, "to": 450000, "currency": "RUR"},
                        "description": "<p>Python & Go microservices</p>",
                    },
                }
            ],
        }

    async def fake_resumes_mine(self: HHClient, access_token: str) -> dict[str, Any]:
        return {"items": [{"id": "res-001", "title": "Senior Python Developer", "updated_at": "2026-12-01T10:00:00Z"}]}

    async def fake_get_resume(self: HHClient, resume_id: str, access_token: str) -> dict[str, Any]:
        assert resume_id == "res-001"
        return {
            "id": "res-001",
            "first_name": "Timur",
            "last_name": "Suleimenov",
            "title": "Senior Python Developer",
            "area": {"name": "Almaty"},
            "contact": [{"type": {"id": "email"}, "value": "timur@example.com"}],
            "skills": "Python backend specialist.",
            "skill_set": ["Python", "FastAPI", "PostgreSQL"],
            "experience": [
                {
                    "company": "Freedom Tech",
                    "position": "Backend Engineer",
                    "start": "2021-03-01",
                    "end": None,
                    "description": "- Built payment APIs\n- Optimized SQL queries",
                }
            ],
            "education": {
                "level": {"name": "Bachelor"},
                "primary": [{"name": "Satbayev University", "result": "Software Engineering", "year": 2020}],
            },
            "language": [{"name": "English", "level": {"name": "C1"}}],
        }

    monkeypatch.setattr(HHClient, "exchange_code", fake_exchange_code)
    monkeypatch.setattr(HHClient, "refresh_access_token", fake_refresh)
    monkeypatch.setattr(HHClient, "get_vacancy", fake_get_vacancy)
    monkeypatch.setattr(HHClient, "get_negotiations", fake_get_negotiations)
    monkeypatch.setattr(HHClient, "get_resumes_mine", fake_resumes_mine)
    monkeypatch.setattr(HHClient, "get_resume", fake_get_resume)

    # 3. OAuth callback stores encrypted tokens
    cb_resp = await client.get(
        f"/api/v1/integrations/hh/callback?code=auth-code-123&state={state}&format=json"
    )
    assert cb_resp.status_code == 200
    assert cb_resp.json()["connected"] is True

    token_row = (
        await db_session.execute(select(IntegrationToken).where(IntegrationToken.provider == "hh"))
    ).scalar_one()
    assert token_row.access_token != "hh-access-token-abc"
    assert decrypt_secret(token_row.access_token) == "hh-access-token-abc"

    # 4. Import vacancy by hh.kz URL
    imp_resp = await client.post(
        "/api/v1/integrations/hh/import-vacancy",
        json={"url_or_id": "https://hh.kz/vacancy/77665544"},
    )
    assert imp_resp.status_code == 200
    imp_data = imp_resp.json()
    assert imp_data["created"] is True
    assert imp_data["vacancy"]["company"] == "Kolesa Group"
    assert imp_data["vacancy"]["work_format"] == "remote"
    assert "FastAPI" in imp_data["vacancy"]["raw_description"]

    # 5. Force token expiry to verify automatic refresh during negotiations sync
    token_row.expires_at = datetime.now(timezone.utc) - timedelta(seconds=10)
    await db_session.commit()

    sync_resp = await client.post("/api/v1/integrations/hh/sync-negotiations")
    assert sync_resp.status_code == 200
    sync_data = sync_resp.json()
    assert sync_data["created_count"] == 1
    assert sync_data["vacancies"][0]["status"] == "hr_screen"
    assert sync_data["vacancies"][0]["currency"] == "RUB"

    # Verify token was refreshed & encrypted
    await db_session.refresh(token_row)
    assert decrypt_secret(token_row.access_token) == "hh-refreshed-access-token"

    # 6. Import hh resume into master_profile
    resumes_resp = await client.get("/api/v1/integrations/hh/resumes")
    assert resumes_resp.status_code == 200
    assert resumes_resp.json()[0]["id"] == "res-001"

    resume_imp = await client.post("/api/v1/integrations/hh/import-resume", json={})
    assert resume_imp.status_code == 200
    prof = resume_imp.json()
    assert prof["profile_json"]["contact"]["full_name"] == "Timur Suleimenov"
    assert "Freedom Tech" in prof["raw_markdown"]


@pytest.mark.asyncio
async def test_linkedin_pdf_and_csv_import(
    client: httpx.AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def fake_chat_json(
        self: OllamaClient,
        model: str,
        system_prompt: str,
        user_prompt: str,
        temperature: float = 0.0,
    ) -> dict[str, Any]:
        return {
            "contact": {"full_name": "Dana Kassymova", "headline": "Staff ML Engineer"},
            "summary": "Experienced in Python and MLOps.",
            "experience": [
                {
                    "company": "DataLab",
                    "role": "Staff ML Engineer",
                    "start_date": "2023-01",
                    "end_date": "Present",
                    "location": "Remote",
                    "highlights": ["Deployed local LLM pipelines."],
                }
            ],
            "skills": ["Python", "PyTorch", "Docker"],
            "projects": [],
            "education": [],
            "certifications": [],
            "languages": [],
        }

    monkeypatch.setattr(OllamaClient, "chat_json", fake_chat_json)

    # 1. Test LinkedIn Save-to-PDF upload in preview mode (using WeasyPrint to generate a real valid PDF!)
    sample_pdf = render_cv_pdf(
        tailored_content_json=None,
        tailored_markdown="# Dana Kassymova\n\nStaff ML Engineer at DataLab (2023-Present).",
    )
    pdf_resp = await client.post(
        "/api/v1/profile/import?preview=true",
        files=[("files", ("Profile.pdf", sample_pdf, "application/pdf"))],
    )
    assert pdf_resp.status_code == 200
    pdf_data = pdf_resp.json()
    assert pdf_data["saved"] is False
    assert pdf_data["profile_json"]["contact"]["full_name"] == "Dana Kassymova"

    # 2. Test LinkedIn Data Export ZIP with CSVs (saved=True)
    zip_buf = io.BytesIO()
    with zipfile.ZipFile(zip_buf, "w") as zf:
        zf.writestr("Profile.csv", "First Name,Last Name,Headline\nDana,Kassymova,Staff ML Engineer\n")
        zf.writestr("Positions.csv", "Company Name,Title,Started On\nDataLab,Staff ML Engineer,Jan 2023\n")
        zf.writestr("Skills.csv", "Name\nPython\nPyTorch\nDocker\n")

    zip_resp = await client.post(
        "/api/v1/profile/import?preview=false",
        files=[("files", ("linkedin_export.zip", zip_buf.getvalue(), "application/zip"))],
    )
    assert zip_resp.status_code == 200
    assert zip_resp.json()["saved"] is True

    # Confirm saved in master_profile
    prof_resp = await client.get("/api/v1/profile")
    assert prof_resp.status_code == 200
    assert prof_resp.json()["profile_json"]["contact"]["full_name"] == "Dana Kassymova"
