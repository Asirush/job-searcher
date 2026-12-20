# JobVault — Local Job Search CRM & AI CV Tailor

Self-hosted, privacy-first job search tracker and local Ollama CV tailoring studio. All data stays in local PostgreSQL and all AI inference runs exclusively against your host machine's Ollama installation (zero external cloud AI calls, zero Ollama container).

## Quick Start (Single-Command Boot)

```bash
cp .env.example .env
docker compose up --build
```

- **Web UI:** http://localhost:3000
- **API Docs (Swagger):** http://localhost:8000/docs
- **Host Ollama Health Check:** http://localhost:8000/api/v1/health/ollama

## Host Ollama Setup (Linux)

JobVault connects from the `api` container to your host Ollama via `host.docker.internal:11434`. On Linux, ensure Ollama listens on the Docker bridge (not only `127.0.0.1`):

```bash
# Example systemd override (`sudo systemctl edit ollama`)
[Service]
Environment="OLLAMA_HOST=0.0.0.0:11434"
```

Then restart Ollama (`sudo systemctl restart ollama`) and verify connectivity in **Settings -> Test Connection** or `curl http://localhost:8000/api/v1/health/ollama`.

## HeadHunter (hh.ru / hh.kz) OAuth2 Setup

1. Generate an encryption key for storing OAuth tokens at rest:
   ```bash
   python3 -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
   ```
   Paste the output into `TOKEN_ENCRYPTION_KEY` in `.env`.
2. Register an OAuth application at https://dev.hh.ru with redirect URI `http://localhost:8000/api/v1/integrations/hh/callback`.
3. Set `HH_CLIENT_ID`, `HH_CLIENT_SECRET`, and `HH_USER_AGENT` in `.env`, restart `api`, and click **Connect HeadHunter** in **Settings**.

## Browser Clipper Extension (`extension/`)

- **Chrome / Edge / Brave:** Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select `extension/`.
- **Firefox:** Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on...**, and select `extension/manifest.json`.

## Verification Commands

```bash
# 1. Validate compose file
docker compose config --quiet

# 2. Run backend pytest suite (mocked Ollama + mocked hh API + WeasyPrint PDF check)
docker compose run --rm --no-deps --entrypoint pytest api -v

# 3. Verify frontend TypeScript & Next.js production build
docker compose build web
```
