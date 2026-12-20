from __future__ import annotations

import json
import re
from typing import Any

JD_ANALYSIS_SYSTEM_PROMPT = """You are a precise technical recruiter and career analyst.
Given a Job Description and a candidate's Master CV (JSON), analyze the job requirements and compare them strictly against the facts in the Master CV.

Return ONLY a valid JSON object matching this exact structure:
{
  "extracted_requirements": {
    "must_have": ["string"],
    "nice_to_have": ["string"],
    "tech_stack": ["string"],
    "red_flags": ["string"]
  },
  "match_score": 0,
  "gap_analysis": {
    "matched_skills": ["string"],
    "missing_skills": ["string"],
    "recommendations": ["string"]
  }
}

Rules:
- match_score must be an integer between 0 and 100 reflecting realistic fit based ONLY on skills and experience actually present in the Master CV.
- Never assume the candidate has a skill that is not present in the Master CV.
- Keep items concise, specific, and deduplicated.
"""

CV_TAILOR_SYSTEM_PROMPT = """You are an expert ATS resume editor and career writer.
Your task is to tailor the candidate's Master CV and write a concise cover letter for the target Job Description.

STRICT INTEGRITY & ZERO-HALLUCINATION RULES (MANDATORY):
1. You are STRICTLY FORBIDDEN from inventing, fabricating, or embellishing any companies, employment dates, job titles, degrees, certifications, projects, metrics, or tools/technologies that are NOT already present in the provided Master CV.
2. You may ONLY reorder, condense, prioritize, and rephrase existing verified experience, projects, and skills from the Master CV so they align clearly with the target job's terminology.
3. Do NOT add missing job requirements into the candidate's CV; instead, report genuine gaps honestly inside `gap_analysis`.
4. Match the language of the Job Description where appropriate while preserving factual accuracy of company names and dates.

Return ONLY a valid JSON object with this exact schema:
{
  "tailored_content_json": {
    "contact": {},
    "summary": "string",
    "experience": [
      {
        "company": "string",
        "role": "string",
        "start_date": "string",
        "end_date": "string",
        "location": "string",
        "highlights": ["string"]
      }
    ],
    "skills": ["string"],
    "projects": [
      {
        "name": "string",
        "description": "string",
        "tech": ["string"],
        "highlights": ["string"]
      }
    ],
    "education": [
      {
        "institution": "string",
        "degree": "string",
        "field": "string",
        "start_year": "string",
        "end_year": "string"
      }
    ],
    "certifications": [],
    "languages": []
  },
  "tailored_markdown": "Full clean Markdown representation of the tailored CV",
  "cover_letter": "Concise 2-4 paragraph tailored cover letter referencing only real experience from Master CV",
  "gap_analysis": {
    "matched_skills": ["string"],
    "missing_skills": ["string"],
    "notes": ["string"]
  }
}
"""

LINKEDIN_PARSE_SYSTEM_PROMPT = """You are a structured CV extraction engine.
Extract the candidate's profile strictly from the provided LinkedIn PDF or CSV export text.
Do NOT invent any companies, dates, titles, skills, or degrees not present in the source text.

Return ONLY a valid JSON object matching this exact schema:
{
  "contact": {
    "full_name": "string",
    "headline": "string",
    "location": "string",
    "email": "string",
    "phone": "string",
    "linkedin": "string",
    "github": "string",
    "website": "string"
  },
  "summary": "string",
  "experience": [
    {
      "company": "string",
      "role": "string",
      "start_date": "string",
      "end_date": "string",
      "location": "string",
      "highlights": ["string"]
    }
  ],
  "skills": ["string"],
  "projects": [],
  "education": [
    {
      "institution": "string",
      "degree": "string",
      "field": "string",
      "start_year": "string",
      "end_year": "string"
    }
  ],
  "certifications": [
    {
      "name": "string",
      "issuer": "string",
      "date": "string"
    }
  ],
  "languages": [
    {
      "name": "string",
      "level": "string"
    }
  ]
}
"""


def build_jd_analysis_user_prompt(
    title: str,
    company: str,
    raw_description: str,
    master_profile_json: dict[str, Any],
) -> str:
    return (
        f"Target Role: {title}\n"
        f"Company: {company}\n\n"
        f"=== JOB DESCRIPTION ===\n{raw_description}\n\n"
        f"=== MASTER CV (JSON) ===\n{json.dumps(master_profile_json, ensure_ascii=False, indent=2)}"
    )


def build_cv_tailor_user_prompt(
    title: str,
    company: str,
    raw_description: str,
    extracted_requirements: dict[str, Any] | None,
    master_profile_json: dict[str, Any],
) -> str:
    req_block = (
        json.dumps(extracted_requirements, ensure_ascii=False, indent=2)
        if extracted_requirements
        else "Not pre-extracted."
    )
    return (
        f"Target Role: {title}\n"
        f"Company: {company}\n\n"
        f"=== JOB DESCRIPTION ===\n{raw_description}\n\n"
        f"=== EXTRACTED REQUIREMENTS ===\n{req_block}\n\n"
        f"=== MASTER CV (SOURCE OF TRUTH - DO NOT INVENT FACTS OUTSIDE THIS) ===\n"
        f"{json.dumps(master_profile_json, ensure_ascii=False, indent=2)}"
    )


def extract_json_object(raw_text: str) -> dict[str, Any]:
    """Parse JSON from an LLM response, stripping optional markdown fences."""
    cleaned = raw_text.strip()
    if not cleaned:
        raise ValueError("Empty response from Ollama")

    # Strip ```json ... ``` fences if present
    fence_match = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", cleaned, flags=re.DOTALL)
    if fence_match:
        cleaned = fence_match.group(1).strip()

    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass

    # Fallback: locate outermost JSON object braces
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start != -1 and end != -1 and end > start:
        parsed = json.loads(cleaned[start : end + 1])
        if isinstance(parsed, dict):
            return parsed

    raise ValueError("Ollama response did not contain a valid JSON object")
