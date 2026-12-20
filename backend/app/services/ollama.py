from __future__ import annotations

import json
from collections.abc import AsyncIterator
from typing import Any

import httpx

from app.config import get_settings
from app.schemas.core import OllamaHealthResponse, OllamaModelInfo
from app.services.prompts import extract_json_object


class OllamaError(RuntimeError):
    """Raised when the host Ollama service fails or returns an invalid payload."""


class OllamaClient:
    """Async HTTP client talking exclusively to the user's host Ollama instance."""

    def __init__(self, base_url: str | None = None, timeout: float | None = None) -> None:
        settings = get_settings()
        self.base_url = (base_url or settings.ollama_base_url).rstrip("/")
        self.timeout = timeout or settings.ollama_timeout_seconds

    async def check_health(self) -> OllamaHealthResponse:
        url = f"{self.base_url}/api/tags"
        try:
            async with httpx.AsyncClient(timeout=min(self.timeout, 10.0)) as client:
                response = await client.get(url)
                response.raise_for_status()
                payload = response.json()
        except httpx.ConnectError as exc:
            return OllamaHealthResponse(
                connected=False,
                base_url=self.base_url,
                models=[],
                error=f"Connection refused by host Ollama at {url}: {exc}",
                actionable_hint=(
                    "Ensure Ollama is running on the host machine and listening on the Docker bridge "
                    "(e.g., set OLLAMA_HOST=0.0.0.0:11434 in your Ollama systemd/service config and "
                    "allow port 11434 from docker0 in your firewall)."
                ),
            )
        except httpx.TimeoutException as exc:
            return OllamaHealthResponse(
                connected=False,
                base_url=self.base_url,
                models=[],
                error=f"Timed out connecting to host Ollama at {url}: {exc}",
                actionable_hint=(
                    "Verify that OLLAMA_BASE_URL points to your reachable host Ollama port and no "
                    "firewall is dropping packets to port 11434."
                ),
            )
        except httpx.HTTPError as exc:
            return OllamaHealthResponse(
                connected=False,
                base_url=self.base_url,
                models=[],
                error=f"Ollama returned an HTTP error from {url}: {exc}",
                actionable_hint="Check the host Ollama logs (`journalctl -u ollama` or terminal output).",
            )

        raw_models = payload.get("models", []) if isinstance(payload, dict) else []
        models = [
            OllamaModelInfo(
                name=m.get("name", ""),
                size=m.get("size"),
                modified_at=m.get("modified_at"),
                digest=m.get("digest"),
            )
            for m in raw_models
            if isinstance(m, dict) and m.get("name")
        ]
        return OllamaHealthResponse(
            connected=True,
            base_url=self.base_url,
            models=models,
        )

    async def chat_json(
        self,
        model: str,
        system_prompt: str,
        user_prompt: str,
        temperature: float = 0.2,
    ) -> dict[str, Any]:
        url = f"{self.base_url}/api/chat"
        body = {
            "model": model,
            "stream": False,
            "format": "json",
            "options": {"temperature": temperature},
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
        }
        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                response = await client.post(url, json=body)
                if response.status_code == 404:
                    raise OllamaError(
                        f"Ollama model '{model}' not found on host ({self.base_url}). "
                        f"Pull it on the host with: ollama pull {model}"
                    )
                response.raise_for_status()
                data = response.json()
        except OllamaError:
            raise
        except httpx.ConnectError as exc:
            raise OllamaError(
                f"Cannot reach host Ollama at {self.base_url}. Ensure Ollama is running and listening on 0.0.0.0:11434."
            ) from exc
        except httpx.HTTPError as exc:
            raise OllamaError(f"Host Ollama request failed: {exc}") from exc

        content = (data.get("message") or {}).get("content", "")
        try:
            return extract_json_object(content)
        except ValueError as exc:
            raise OllamaError(f"Ollama returned non-JSON output: {exc}") from exc

    async def chat_stream(
        self,
        model: str,
        system_prompt: str,
        user_prompt: str,
        temperature: float = 0.2,
        json_mode: bool = True,
    ) -> AsyncIterator[str]:
        url = f"{self.base_url}/api/chat"
        body: dict[str, Any] = {
            "model": model,
            "stream": True,
            "options": {"temperature": temperature},
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
        }
        if json_mode:
            body["format"] = "json"

        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                async with client.stream("POST", url, json=body) as response:
                    if response.status_code == 404:
                        raise OllamaError(
                            f"Ollama model '{model}' not found on host ({self.base_url}). "
                            f"Pull it on the host with: ollama pull {model}"
                        )
                    response.raise_for_status()
                    async for line in response.aiter_lines():
                        if not line.strip():
                            continue
                        chunk = json.loads(line)
                        if chunk.get("error"):
                            raise OllamaError(str(chunk["error"]))
                        delta = (chunk.get("message") or {}).get("content", "")
                        if delta:
                            yield delta
                        if chunk.get("done"):
                            break
        except OllamaError:
            raise
        except httpx.ConnectError as exc:
            raise OllamaError(
                f"Cannot reach host Ollama at {self.base_url}. Ensure Ollama is running and listening on 0.0.0.0:11434."
            ) from exc
        except httpx.HTTPError as exc:
            raise OllamaError(f"Host Ollama streaming request failed: {exc}") from exc


def get_ollama_client() -> OllamaClient:
    return OllamaClient()
