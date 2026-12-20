from __future__ import annotations

import csv
import io
import zipfile
from typing import Any

from pypdf import PdfReader

from app.schemas.core import MasterProfilePayload
from app.services.ollama import OllamaClient
from app.services.prompts import LINKEDIN_PARSE_SYSTEM_PROMPT

SUPPORTED_CSV_NAMES = {
    "profile.csv",
    "positions.csv",
    "education.csv",
    "skills.csv",
    "certifications.csv",
    "languages.csv",
    "projects.csv",
}


class LinkedInImportError(ValueError):
    """Raised when an uploaded LinkedIn PDF or CSV export cannot be read."""


def extract_text_from_pdf(data: bytes) -> str:
    try:
        reader = PdfReader(io.BytesIO(data))
        pages = [page.extract_text() or "" for page in reader.pages]
        text = "\n\n".join(p.strip() for p in pages if p.strip())
    except Exception as exc:
        raise LinkedInImportError(f"Could not read PDF file: {exc}") from exc
    if not text:
        raise LinkedInImportError("PDF did not contain extractable text.")
    return text


def format_csv_text(filename: str, data: bytes) -> str:
    try:
        decoded = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        decoded = data.decode("latin-1", errors="replace")

    reader = csv.DictReader(io.StringIO(decoded))
    rows = []
    for row in reader:
        cleaned = {k.strip(): (v.strip() if isinstance(v, str) else v) for k, v in row.items() if k}
        if any(cleaned.values()):
            rows.append(cleaned)
    if not rows:
        return ""

    lines = [f"=== {filename} ==="]
    for idx, row in enumerate(rows, start=1):
        pairs = "; ".join(f"{k}: {v}" for k, v in row.items() if v)
        lines.append(f"{idx}. {pairs}")
    return "\n".join(lines)


def extract_text_from_zip(data: bytes) -> str:
    sections: list[str] = []
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            for info in zf.infolist():
                if info.is_dir():
                    continue
                basename = info.filename.rsplit("/", 1)[-1].lower()
                if basename in SUPPORTED_CSV_NAMES or basename.endswith(".csv"):
                    formatted = format_csv_text(basename, zf.read(info))
                    if formatted:
                        sections.append(formatted)
    except zipfile.BadZipFile as exc:
        raise LinkedInImportError("Uploaded ZIP archive is invalid.") from exc

    if not sections:
        raise LinkedInImportError("ZIP archive did not contain any readable LinkedIn CSV files.")
    return "\n\n".join(sections)


def extract_linkedin_upload_text(files: list[tuple[str, bytes]]) -> str:
    if not files:
        raise LinkedInImportError("No files uploaded.")

    sections: list[str] = []
    for filename, data in files:
        lower = filename.lower()
        if lower.endswith(".pdf"):
            sections.append(f"=== LinkedIn PDF ({filename}) ===\n{extract_text_from_pdf(data)}")
        elif lower.endswith(".csv"):
            formatted = format_csv_text(filename, data)
            if formatted:
                sections.append(formatted)
        elif lower.endswith(".zip"):
            sections.append(extract_text_from_zip(data))
        else:
            raise LinkedInImportError(
                f"Unsupported file type '{filename}'. Upload a LinkedIn Save-to-PDF (.pdf), "
                "Data Export CSV (.csv), or LinkedIn export archive (.zip)."
            )

    combined = "\n\n".join(s for s in sections if s.strip()).strip()
    if not combined:
        raise LinkedInImportError("Uploaded files did not contain any extractable profile data.")
    return combined


async def parse_linkedin_profile_with_ollama(
    raw_text: str,
    model: str,
    ollama: OllamaClient,
) -> dict[str, Any]:
    user_prompt = (
        "Parse the following LinkedIn profile export strictly into the required JSON schema. "
        "Do not invent any missing details.\n\n"
        f"{raw_text[:28000]}"
    )
    parsed = await ollama.chat_json(
        model=model,
        system_prompt=LINKEDIN_PARSE_SYSTEM_PROMPT,
        user_prompt=user_prompt,
        temperature=0.0,
    )
    validated = MasterProfilePayload.model_validate(parsed)
    return validated.model_dump()
