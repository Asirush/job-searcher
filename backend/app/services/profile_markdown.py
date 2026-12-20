from __future__ import annotations

from typing import Any


def profile_json_to_markdown(profile: dict[str, Any]) -> str:
    """Deterministically render a structured CV JSON object into clean Markdown."""
    lines: list[str] = []

    contact = profile.get("contact") or {}
    name = contact.get("full_name") or contact.get("name") or ""
    headline = contact.get("headline") or contact.get("title") or ""
    if name:
        lines.append(f"# {name}")
    if headline:
        lines.append(f"**{headline}**")

    contact_parts = [
        contact.get("location"),
        contact.get("email"),
        contact.get("phone"),
        contact.get("telegram"),
        contact.get("linkedin"),
        contact.get("github"),
        contact.get("website"),
    ]
    contact_line = " | ".join(str(p).strip() for p in contact_parts if p and str(p).strip())
    if contact_line:
        lines.append(contact_line)

    summary = (profile.get("summary") or "").strip()
    if summary:
        lines.extend(["", "## Summary", summary])

    skills = profile.get("skills") or []
    if skills:
        lines.extend(["", "## Skills"])
        rendered_skills: list[str] = []
        for item in skills:
            if isinstance(item, dict):
                cat = item.get("category") or item.get("group")
                vals = item.get("items") or item.get("skills") or []
                if cat and vals:
                    rendered_skills.append(f"- **{cat}:** {', '.join(str(v) for v in vals)}")
                elif item.get("name"):
                    rendered_skills.append(str(item["name"]))
            elif isinstance(item, str) and item.strip():
                rendered_skills.append(item.strip())
        if rendered_skills and all(not s.startswith("- ") for s in rendered_skills):
            lines.append(", ".join(rendered_skills))
        else:
            lines.extend(rendered_skills)

    experience = profile.get("experience") or []
    if experience:
        lines.extend(["", "## Experience"])
        for exp in experience:
            if not isinstance(exp, dict):
                continue
            role = exp.get("role") or exp.get("title") or "Role"
            company = exp.get("company") or ""
            header = f"### {role} — {company}" if company else f"### {role}"
            lines.append(header)
            start = exp.get("start_date") or exp.get("start") or ""
            end = exp.get("end_date") or exp.get("end") or "Present"
            loc = exp.get("location") or ""
            meta = " | ".join(p for p in [f"{start} – {end}" if start else "", loc] if p)
            if meta:
                lines.append(f"*{meta}*")
            if exp.get("summary"):
                lines.append(str(exp["summary"]).strip())
            for bullet in exp.get("highlights") or exp.get("bullets") or []:
                if bullet and str(bullet).strip():
                    lines.append(f"- {str(bullet).strip()}")
            lines.append("")

    projects = profile.get("projects") or []
    if projects:
        lines.extend(["", "## Projects"])
        for proj in projects:
            if not isinstance(proj, dict):
                continue
            pname = proj.get("name") or "Project"
            tech = proj.get("tech") or proj.get("technologies") or []
            tech_str = f" ({', '.join(str(t) for t in tech)})" if isinstance(tech, list) and tech else ""
            lines.append(f"### {pname}{tech_str}")
            if proj.get("description"):
                lines.append(str(proj["description"]).strip())
            for bullet in proj.get("highlights") or []:
                if bullet and str(bullet).strip():
                    lines.append(f"- {str(bullet).strip()}")

    education = profile.get("education") or []
    if education:
        lines.extend(["", "## Education"])
        for edu in education:
            if not isinstance(edu, dict):
                continue
            degree = edu.get("degree") or ""
            field = edu.get("field") or ""
            inst = edu.get("institution") or edu.get("school") or ""
            years = " – ".join(
                str(y) for y in [edu.get("start_year") or edu.get("start_date"), edu.get("end_year") or edu.get("end_date")] if y
            )
            parts = [p for p in [f"{degree} {field}".strip(), inst, years] if p]
            if parts:
                lines.append(f"- {' — '.join(parts)}")

    certifications = profile.get("certifications") or []
    if certifications:
        lines.extend(["", "## Certifications"])
        for cert in certifications:
            if isinstance(cert, dict):
                parts = [p for p in [cert.get("name"), cert.get("issuer"), cert.get("year") or cert.get("date")] if p]
                if parts:
                    lines.append(f"- {' — '.join(str(p) for p in parts)}")
            elif isinstance(cert, str) and cert.strip():
                lines.append(f"- {cert.strip()}")

    languages = profile.get("languages") or []
    if languages:
        lines.extend(["", "## Languages"])
        lang_parts: list[str] = []
        for lang in languages:
            if isinstance(lang, dict):
                lname = lang.get("name") or lang.get("language") or ""
                level = lang.get("level") or lang.get("proficiency") or ""
                if lname:
                    lang_parts.append(f"{lname} ({level})" if level else lname)
            elif isinstance(lang, str) and lang.strip():
                lang_parts.append(lang.strip())
        if lang_parts:
            lines.append(", ".join(lang_parts))

    return "\n".join(lines).strip()
