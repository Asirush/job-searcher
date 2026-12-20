from __future__ import annotations

from pathlib import Path
from typing import Any

import markdown
from jinja2 import Environment, FileSystemLoader, select_autoescape
from weasyprint import HTML

TEMPLATES_DIR = Path(__file__).resolve().parent.parent / "templates"

_jinja_env = Environment(
    loader=FileSystemLoader(str(TEMPLATES_DIR)),
    autoescape=select_autoescape(["html", "xml"]),
)


def render_cv_html(
    tailored_content_json: dict[str, Any] | None,
    tailored_markdown: str,
    doc_title: str = "Tailored CV",
) -> str:
    template = _jinja_env.get_template("cv_ats.html")
    use_structured = bool(
        tailored_content_json
        and (
            tailored_content_json.get("experience")
            or tailored_content_json.get("summary")
            or tailored_content_json.get("contact")
        )
    )
    rendered_md_html = ""
    if not use_structured:
        rendered_md_html = markdown.markdown(
            tailored_markdown or "",
            extensions=["extra", "sane_lists"],
        )

    return template.render(
        doc_title=doc_title,
        structured=tailored_content_json if use_structured else None,
        rendered_markdown_html=rendered_md_html,
    )


def render_cv_pdf(
    tailored_content_json: dict[str, Any] | None,
    tailored_markdown: str,
    doc_title: str = "Tailored CV",
) -> bytes:
    html_str = render_cv_html(
        tailored_content_json=tailored_content_json,
        tailored_markdown=tailored_markdown,
        doc_title=doc_title,
    )
    pdf_bytes = HTML(string=html_str).write_pdf()
    return bytes(pdf_bytes)
