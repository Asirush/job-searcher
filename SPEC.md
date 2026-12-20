# Project Specification: Local Job Search CRM & AI CV Tailor ("JobVault")

## 1. Goal
Build a self-hosted, Docker Compose web application for tracking job vacancies, managing application history/interviews, syncing with HeadHunter (hh.ru / hh.kz), clipping jobs from LinkedIn via a browser extension, and tailoring a Master CV to each job description using a local Ollama LLM.

## 2. Tech Stack & Architecture (Docker Compose)
Use a clean, maintainable multi-container setup via `docker-compose.yml`:
- **Database (`db`):** PostgreSQL 16 (persistent named volume).
- **Backend (`api`):** Python 3.12 + FastAPI + SQLAlchemy 2.0 (async) + Alembic migrations + Pydantic v2 + WeasyPrint (for HTML-to-PDF CV export).
- **Frontend (`web`):** Next.js (App Router, TypeScript, Tailwind CSS, shadcn/ui) with Kanban board, table view, vacancy detail timeline, and split-pane CV diff editor.
- **Browser Clipper (`extension/`):** Minimal Chrome/Firefox Manifest V3 extension that extracts job title, company, salary, URL, and raw job description from the active tab (LinkedIn Jobs, hh.ru/hh.kz, or generic pages) and POSTs to `http://localhost:8000/api/v1/ingest`.
- **Local AI (Host Ollama — NO Container):**
- **DO NOT** include an `ollama` service in `docker-compose.yml` or any override file. The app must connect exclusively to the user's existing local Ollamainstallation on the host machine.
- Configure the `api` service in `docker-compose.yml` with:
  ```yaml
  extra_hosts:
    - "host.docker.internal:host-gateway"
  environment:
    - OLLAMA_BASE_URL=${OLLAMA_BASE_URL:-[http://host.docker.internal:11434](http://host.docker.internal:11434)}
  ```
- Provide a `/api/v1/health/ollama` endpoint that pings `${OLLAMA_BASE_URL}/api/tags` and returns the list of installed local models (or a clear actionableerror if the host refuses the connection).


## 3. Core Data Model (PostgreSQL)
Design normalized tables with Alembic migrations:
1. `master_profile`: Single canonical structured CV stored as JSONB (`contact`, `summary`, `experience[]`, `skills[]`, `projects[]`, `education[]`, `certifications[]`, `languages[]`) + raw Markdown representation + `updated_at`.
2. `vacancies`: `id`, `source` (`hh`, `linkedin`, `manual`), `external_id` (unique per source for deduplication), `url`, `company`, `title`, `location`, `work_format` (`remote`, `hybrid`, `onsite`), `salary_min`, `salary_max`, `currency`, `raw_description`, `extracted_requirements` (JSONB), `match_score` (int 0–100), `status` (`saved`, `tailoring`, `applied`, `hr_screen`, `tech_interview`, `final`, `offer`, `rejected`, `ghosted`), `next_followup_at`, `created_at`, `updated_at`.
3. `vacancy_events`: Audit & history log linked to `vacancies.id` (`id`, `vacancy_id`, `event_type` [`status_change`, `note`, `interview`, `recruiter_message`, `hh_sync`], `title`, `body`, `occurred_at`).
4. `contacts`: Recruiters/hiring managers linked to `vacancies.id` (`name`, `role`, `channel`, `handle_or_email`, `notes`).
5. `cv_versions`: Tailored CVs linked to `vacancies.id` (`id`, `vacancy_id`, `version_number`, `model_used`, `tailored_content_json` JSONB, `tailored_markdown`, `cover_letter`, `gap_analysis_json` JSONB, `created_at`).
6. `integration_tokens`: Encrypted OAuth tokens for HeadHunter (`provider`, `access_token`, `refresh_token`, `expires_at`).

## 4. Required Features & Workflows

### A. Integrations (hh & LinkedIn)
- **HeadHunter (hh.ru / hh.kz) Official OAuth2:**
  - Implement OAuth2 authorization code flow against `https://hh.ru/oauth/authorize` and `https://api.hh.ru/token` using `HH_CLIENT_ID`, `HH_CLIENT_SECRET`, `HH_REDIRECT_URI`, and a configurable `HH_USER_AGENT` from `.env`.
  - Endpoints to:
    1. Import a vacancy by hh URL or ID (`GET /vacancies/{id}`).
    2. Sync user's existing hh applications/negotiations (`GET /negotiations`) into `vacancies` and `vacancy_events`.
    3. Import user's existing hh resume (`GET /resumes/mine`) into `master_profile`.
- **LinkedIn (Safe, Ban-Free Workflow):**
  - **DO NOT** build headless Playwright/Selenium scrapers or automated LinkedIn bots.
  - Provide a `/profile/import` endpoint accepting LinkedIn "Save to PDF" or LinkedIn Data Export CSVs to parse (via Ollama structured extraction) into `master_profile`.
  - Provide the `extension/` browser clipper to send any open LinkedIn job page directly to `POST /api/v1/ingest` with one click.

### B. Local AI (Ollama) CV Tailoring Pipeline
- Allow configuring the Ollama model per task in Settings (e.g., `OLLAMA_FAST_MODEL` for JD parsing/extraction, `OLLAMA_WRITER_MODEL` for CV rewriting).
- **Step 1 — JD Analysis:** Extract structured requirements (`must_have`, `nice_to_have`, `tech_stack`, `red_flags`) and compute a `match_score` + `gap_analysis` against `master_profile`.
- **Step 2 — CV Tailoring:** Streamed generation of a tailored CV (`cv_versions`) + concise cover letter.
  - **Strict Prompt Constraint:** System prompt must explicitly forbid inventing companies, dates, titles, or tools not present in `master_profile`. It may only reorder, condense, and rephrase existing experience to align with the job's terminology.
- **Step 3 — Review & Export:** UI displays a side-by-side diff (Master CV vs. Tailored CV), lets the user manually edit the tailored Markdown/JSON, and exports a clean, ATS-friendly PDF via WeasyPrint (`GET /api/v1/cv-versions/{id}/pdf`).

### C. Job Search Tracker UI
- **Dashboard:** Funnel metrics (applications by stage, response rate, upcoming follow-ups).
- **Pipeline View:** Switchable Kanban board (drag-and-drop status updates that automatically log a `vacancy_events` entry) and filterable Table view.
- **Vacancy Workspace:** Left pane shows JD + extracted keywords/gaps + timeline/notes; right pane shows tailored CV editor, diff view, cover letter, and PDF download.

## 5. Constraints & Non-Functional Requirements
- **Privacy First:** Zero external cloud AI calls, zero third-party analytics, all data stays in local PostgreSQL.
- **Single-Command Boot:** `cp .env.example .env && docker compose up --build` must bring up the entire stack, auto-run Alembic migrations, and serve the UI on `http://localhost:3000` and API docs on `http://localhost:8000/docs`.
- **Negative Constraints:**
  - Do not hardcode credentials or tokens anywhere in code.
  - Do not use headless browsers to scrape LinkedIn or hh.
  - Do not overwrite `master_profile` when generating a tailored CV.

## 6. Definition of Done & Verification Checks
Implement in clean phases (1: Docker + DB + API skeleton, 2: Master CV + Ollama pipeline + PDF export, 3: hh OAuth + Browser Extension, 4: Next.js UI). After each phase, run and verify:
1. `docker compose config --quiet` passes with zero errors.
2. Backend unit & API tests pass via `pytest` (including mocked Ollama and mocked hh API responses).
3. Frontend compiles cleanly via `npm run build` with zero TypeScript errors.
4. End-to-end smoke check: `POST /api/v1/ingest` creates a vacancy, triggers mocked/local Ollama analysis, generates a `cv_version`, and returns a valid `application/pdf` binary.
