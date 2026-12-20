from __future__ import annotations

import json
from collections.abc import AsyncIterator
from typing import Any

import httpx
import pytest

from app.services.ollama import OllamaClient

SAMPLE_MASTER_PROFILE = {
    "contact": {
        "full_name": "Alexey Petrov",
        "headline": "Senior Backend Engineer",
        "location": "Almaty, Kazakhstan",
        "email": "alexey@example.com",
    },
    "summary": "Backend engineer with 6+ years building Python, FastAPI, and PostgreSQL systems.",
    "experience": [
        {
            "company": "FinTech Corp",
            "role": "Senior Python Developer",
            "start_date": "2022-01",
            "end_date": "Present",
            "location": "Remote",
            "highlights": [
                "Designed async FastAPI microservices handling 3k RPS with PostgreSQL.",
                "Containerized CI/CD pipelines using Docker Compose.",
            ],
        }
    ],
    "skills": ["Python", "FastAPI", "PostgreSQL", "Docker", "SQLAlchemy"],
    "projects": [
        {
            "name": "LedgerSync",
            "description": "High-throughput accounting reconciliation service.",
            "tech": ["Python", "PostgreSQL"],
            "highlights": ["Cut reconciliation latency by 45%."],
        }
    ],
    "education": [
        {
            "institution": "KBTU",
            "degree": "BSc",
            "field": "Computer Science",
            "start_year": "2015",
            "end_year": "2019",
        }
    ],
    "certifications": [],
    "languages": [{"name": "Russian", "level": "Native"}, {"name": "English", "level": "C1"}],
}


@pytest.mark.asyncio
async def test_master_profile_crud_and_markdown_generation(client: httpx.AsyncClient) -> None:
    initial = await client.get("/api/v1/profile")
    assert initial.status_code == 200
    assert initial.json()["id"] == 1

    updated = await client.put(
        "/api/v1/profile",
        json={"profile_json": SAMPLE_MASTER_PROFILE},
    )
    assert updated.status_code == 200
    body = updated.json()
    assert body["profile_json"]["contact"]["full_name"] == "Alexey Petrov"
    assert "# Alexey Petrov" in body["raw_markdown"]
    assert "FinTech Corp" in body["raw_markdown"]


@pytest.mark.asyncio
async def test_e2e_ingest_analyze_tailor_stream_and_pdf(
    client: httpx.AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # 1. Seed Master Profile
    prof_resp = await client.put(
        "/api/v1/profile",
        json={"profile_json": SAMPLE_MASTER_PROFILE},
    )
    assert prof_resp.status_code == 200
    original_profile_json = prof_resp.json()["profile_json"]
    original_markdown = prof_resp.json()["raw_markdown"]

    # 2. Ingest a vacancy
    ingest_resp = await client.post(
        "/api/v1/ingest",
        json={
            "source": "hh",
            "external_id": "104556677",
            "url": "https://hh.kz/vacancy/104556677",
            "company": "Kaspi Tech",
            "title": "Senior Python Engineer (Разработчик Python)",
            "location": "Almaty",
            "work_format": "hybrid",
            "salary_min": 1800000,
            "salary_max": 2400000,
            "currency": "KZT",
            "raw_description": "We need Python 3.12, FastAPI, PostgreSQL, Docker, and Kubernetes.",
        },
    )
    assert ingest_resp.status_code == 201
    vacancy_id = ingest_resp.json()["vacancy"]["id"]

    # 3. Mock Ollama for JD analysis + verify prompts
    captured_prompts: list[tuple[str, str]] = []

    async def fake_chat_json(
        self: OllamaClient,
        model: str,
        system_prompt: str,
        user_prompt: str,
        temperature: float = 0.2,
    ) -> dict[str, Any]:
        captured_prompts.append((system_prompt, user_prompt))
        if "extracted_requirements" in system_prompt:
            return {
                "extracted_requirements": {
                    "must_have": ["Python 3.12", "FastAPI", "PostgreSQL"],
                    "nice_to_have": ["Kubernetes"],
                    "tech_stack": ["Python", "FastAPI", "PostgreSQL", "Docker", "Kubernetes"],
                    "red_flags": [],
                },
                "match_score": 86,
                "gap_analysis": {
                    "matched_skills": ["Python", "FastAPI", "PostgreSQL", "Docker"],
                    "missing_skills": ["Kubernetes"],
                    "recommendations": ["Highlight Docker Compose experience and async FastAPI scale."],
                },
            }
        return {
            "tailored_content_json": {
                **SAMPLE_MASTER_PROFILE,
                "summary": "Senior Python & FastAPI engineer (Опыт работы с PostgreSQL и Docker) aligned with Kaspi Tech backend systems.",
            },
            "tailored_markdown": "# Alexey Petrov\n\nSenior Python & FastAPI engineer.",
            "cover_letter": "Dear Kaspi Tech team, my FastAPI and PostgreSQL work at FinTech Corp aligns strongly.",
            "gap_analysis": {
                "matched_skills": ["Python", "FastAPI", "PostgreSQL", "Docker"],
                "missing_skills": ["Kubernetes"],
                "notes": ["Did not add Kubernetes because it is absent from Master CV."],
            },
        }

    async def fake_chat_stream(
        self: OllamaClient,
        model: str,
        system_prompt: str,
        user_prompt: str,
        temperature: float = 0.2,
        json_mode: bool = True,
    ) -> AsyncIterator[str]:
        captured_prompts.append((system_prompt, user_prompt))
        payload = json.dumps(
            {
                "tailored_content_json": {
                    **SAMPLE_MASTER_PROFILE,
                    "summary": "Streamed tailored summary for Kaspi Tech (Python, FastAPI, PostgreSQL).",
                },
                "tailored_markdown": "# Alexey Petrov\n\nStreamed tailored CV for Kaspi Tech.",
                "cover_letter": "Dear Hiring Manager, excited to apply for Senior Python Engineer.",
                "gap_analysis": {
                    "matched_skills": ["Python", "FastAPI", "PostgreSQL"],
                    "missing_skills": ["Kubernetes"],
                    "notes": [],
                },
            },
            ensure_ascii=False,
        )
        # Emit in 3 chunks to verify SSE streaming
        yield payload[:80]
        yield payload[80:180]
        yield payload[180:]

    monkeypatch.setattr(OllamaClient, "chat_json", fake_chat_json)
    monkeypatch.setattr(OllamaClient, "chat_stream", fake_chat_stream)

    # Run Step 1: JD Analysis
    analyze_resp = await client.post(f"/api/v1/vacancies/{vacancy_id}/analyze")
    assert analyze_resp.status_code == 200
    a_data = analyze_resp.json()
    assert a_data["match_score"] == 86
    assert "FastAPI" in a_data["extracted_requirements"]["must_have"]
    assert "Kubernetes" in a_data["gap_analysis"]["missing_skills"]

    # Run Step 2a: Non-stream tailoring (v1)
    v1_resp = await client.post(f"/api/v1/vacancies/{vacancy_id}/tailor?stream=false")
    assert v1_resp.status_code == 200
    v1 = v1_resp.json()
    assert v1["version_number"] == 1
    assert "Kaspi Tech" in v1["cover_letter"]
    cv_v1_id = v1["id"]

    # Verify strict zero-hallucination prompt constraint was passed to Ollama
    tailor_system_prompt = captured_prompts[-1][0]
    assert "STRICTLY FORBIDDEN from inventing" in tailor_system_prompt

    # Run Step 2b: Streamed SSE tailoring (v2)
    sse_resp = await client.post(f"/api/v1/vacancies/{vacancy_id}/tailor?stream=true")
    assert sse_resp.status_code == 200
    assert sse_resp.headers["content-type"].startswith("text/event-stream")
    sse_text = sse_resp.text
    assert "event: start" in sse_text
    assert "event: chunk" in sse_text
    assert "event: complete" in sse_text

    # Confirm versions list has v2 and v1
    versions_resp = await client.get(f"/api/v1/vacancies/{vacancy_id}/cv-versions")
    assert versions_resp.status_code == 200
    versions = versions_resp.json()
    assert [v["version_number"] for v in versions] == [2, 1]

    # Confirm master_profile was NEVER overwritten by tailoring
    prof_after = await client.get("/api/v1/profile")
    assert prof_after.status_code == 200
    assert prof_after.json()["profile_json"] == original_profile_json
    assert prof_after.json()["raw_markdown"] == original_markdown

    # Edit v1 markdown manually
    patch_cv = await client.patch(
        f"/api/v1/cv-versions/{cv_v1_id}",
        json={"tailored_markdown": "# Alexey Petrov\n\nManually refined CV for Kaspi Tech."},
    )
    assert patch_cv.status_code == 200
    assert "Manually refined CV" in patch_cv.json()["tailored_markdown"]

    # Step 3: Export PDF via WeasyPrint (structured JSON + markdown fallback)
    pdf_resp = await client.get(f"/api/v1/cv-versions/{cv_v1_id}/pdf")
    assert pdf_resp.status_code == 200
    assert pdf_resp.headers["content-type"] == "application/pdf"
    assert pdf_resp.content.startswith(b"%PDF-")
    assert len(pdf_resp.content) > 1000

    pdf_md_resp = await client.get(f"/api/v1/cv-versions/{cv_v1_id}/pdf?source=markdown")
    assert pdf_md_resp.status_code == 200
    assert pdf_md_resp.headers["content-type"] == "application/pdf"
    assert pdf_md_resp.content.startswith(b"%PDF-")
