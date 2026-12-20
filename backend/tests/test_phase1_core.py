from __future__ import annotations

from datetime import datetime, timedelta, timezone

import httpx
import pytest

from app.schemas.core import OllamaHealthResponse, OllamaModelInfo
from app.services.ollama import OllamaClient, get_ollama_client


@pytest.mark.asyncio
async def test_health_ok(client: httpx.AsyncClient) -> None:
    resp = await client.get("/api/v1/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok", "database": "ok"}


@pytest.mark.asyncio
async def test_ollama_health_connected_and_error(
    client: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def mock_ok(self: OllamaClient) -> OllamaHealthResponse:
        return OllamaHealthResponse(
            connected=True,
            base_url=self.base_url,
            models=[OllamaModelInfo(name="llama3.2:latest"), OllamaModelInfo(name="qwen2.5:14b")],
        )

    monkeypatch.setattr(OllamaClient, "check_health", mock_ok)
    resp = await client.get("/api/v1/health/ollama")
    assert resp.status_code == 200
    data = resp.json()
    assert data["connected"] is True
    assert [m["name"] for m in data["models"]] == ["llama3.2:latest", "qwen2.5:14b"]

    async def mock_refused(self: OllamaClient) -> OllamaHealthResponse:
        return OllamaHealthResponse(
            connected=False,
            base_url=self.base_url,
            models=[],
            error="Connection refused",
            actionable_hint="Set OLLAMA_HOST=0.0.0.0:11434",
        )

    monkeypatch.setattr(OllamaClient, "check_health", mock_refused)
    resp2 = await client.get("/api/v1/health/ollama")
    assert resp2.status_code == 200
    data2 = resp2.json()
    assert data2["connected"] is False
    assert "OLLAMA_HOST" in data2["actionable_hint"]


@pytest.mark.asyncio
async def test_settings_read_and_update(client: httpx.AsyncClient) -> None:
    resp = await client.get("/api/v1/settings")
    assert resp.status_code == 200
    assert resp.json()["ollama_fast_model"] == "llama3.2:latest"

    upd = await client.put(
        "/api/v1/settings",
        json={"ollama_fast_model": "qwen2.5:3b", "ollama_writer_model": "llama3.1:8b"},
    )
    assert upd.status_code == 200
    assert upd.json()["ollama_fast_model"] == "qwen2.5:3b"
    assert upd.json()["ollama_writer_model"] == "llama3.1:8b"


@pytest.mark.asyncio
async def test_ingest_deduplication_and_status_event_logging(client: httpx.AsyncClient) -> None:
    payload = {
        "source": "linkedin",
        "external_id": "li-998877",
        "url": "https://www.linkedin.com/jobs/view/998877",
        "company": "Acme Cloud",
        "title": "Senior Python Engineer",
        "location": "Remote",
        "work_format": "remote",
        "salary_min": 5000,
        "salary_max": 7000,
        "currency": "USD",
        "raw_description": "FastAPI, PostgreSQL, Docker required.",
    }

    r1 = await client.post("/api/v1/ingest", json=payload)
    assert r1.status_code == 201
    body1 = r1.json()
    assert body1["created"] is True
    vacancy_id = body1["vacancy"]["id"]

    # Second ingest with same (source, external_id) deduplicates cleanly
    r2 = await client.post("/api/v1/ingest", json=payload)
    assert r2.status_code == 200
    body2 = r2.json()
    assert body2["created"] is False
    assert body2["vacancy"]["id"] == vacancy_id

    # Move status -> should automatically append a status_change event
    followup = (datetime.now(timezone.utc) + timedelta(days=2)).isoformat()
    patch_resp = await client.patch(
        f"/api/v1/vacancies/{vacancy_id}",
        json={"status": "applied", "next_followup_at": followup},
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["status"] == "applied"

    # Add contact & manual note event
    c_resp = await client.post(
        f"/api/v1/vacancies/{vacancy_id}/contacts",
        json={"name": "Elena HR", "role": "Recruiter", "channel": "Telegram", "handle_or_email": "@elena"},
    )
    assert c_resp.status_code == 201

    e_resp = await client.post(
        f"/api/v1/vacancies/{vacancy_id}/events",
        json={"event_type": "interview", "title": "Intro call scheduled", "body": "30 min Zoom"},
    )
    assert e_resp.status_code == 201

    detail = await client.get(f"/api/v1/vacancies/{vacancy_id}")
    assert detail.status_code == 200
    detail_json = detail.json()
    assert len(detail_json["contacts"]) == 1
    event_types = [e["event_type"] for e in detail_json["events"]]
    assert "status_change" in event_types
    assert "interview" in event_types

    # Dashboard metrics
    metrics = await client.get("/api/v1/dashboard/metrics")
    assert metrics.status_code == 200
    m = metrics.json()
    assert m["total_vacancies"] == 1
    assert m["by_status"]["applied"] == 1
    assert len(m["upcoming_followups"]) == 1
