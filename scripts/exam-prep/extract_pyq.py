#!/usr/bin/env python3
"""
Zero-budget UGC-NET / SET / BET PYQ PDF extractor.

Two-stage free-tier pipeline:
1. Render PDF pages to high-res PNGs via PyMuPDF (`fitz`) or `pdftoppm` fallback.
2. Stage 1 (Vision): Run sliding-window extraction via Gemini Flash (`GEMINI_API_KEY`)
   with per-window disk checkpoints (`windows/`), numbered-key round robin, 429 exponential backoff, pacing,
   strict JSON output, closed-enum syllabus unit tagging, and bounding-box detection.
3. Crop detected figures/graphs/charts using Pillow into compressed `.webp` files.
4. Optionally parse and join an official Answer Key PDF (supporting both sequential
   Q. No. -> (1)..(4) keys and NTA 10-digit Question ID -> Correct Opt_ID / 'D' keys).
5. Stage 2 (Optional Explanations): After Answer Key matching locks in verified keys,
   generate original explanations in batches (`--with-explanations`) via Groq
   (`GROQ_API_KEY`) or Gemini (`--explainer auto|groq|gemini`), preserving Gemini's
   free daily Vision quota.
6. Output `extracted.json` + a self-contained visual `review.html` for fast QA
   before importing into PostgreSQL via `scripts/exam-prep/import-pyq.mjs`.

Usage:
  python3 scripts/exam-prep/extract_pyq.py \
    --pdf data/papers/08/paper.pdf \
    --subject ugc-net-commerce \
    --paper-title "UGC-NET Commerce June 2026" \
    --year 2026 \
    --session "June 2026" \
    --answer-key-pdf data/papers/08/key.pdf \
    --out-dir out/ugc-net-commerce-june-2026 \
    --with-explanations
"""

from __future__ import annotations

import argparse
import base64
import html
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

import requests
from PIL import Image

try:
    import fitz  # PyMuPDF
except ImportError:
    fitz = None


REPO_ROOT = Path(__file__).resolve().parents[2]
TAXONOMY_PATH = Path(__file__).with_name("syllabus_taxonomy.json")
GEMINI_API_URL = (
    "https://generativelanguage.googleapis.com/v1beta/models/"
    "{model}:generateContent"
)
GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions"
MAX_NUMBERED_KEYS = 10


class ApiKeyPool:
    """Small process-local round-robin pool matching the app's numbered key convention."""

    def __init__(self, env_prefix: str) -> None:
        self.provider = env_prefix.removesuffix("_API_KEY").lower()
        self.keys = self._read_keys(env_prefix)
        self._cursor = 0

    @staticmethod
    def _read_keys(env_prefix: str) -> list[str]:
        values: list[str] = []
        for suffix in [""] + [f"_{idx}" for idx in range(1, MAX_NUMBERED_KEYS + 1)]:
            value = os.environ.get(f"{env_prefix}{suffix}", "").strip()
            if value and value not in values:
                values.append(value)
        return values

    def next(self) -> str:
        if not self.keys:
            raise RuntimeError(f"No {self.provider} API keys are configured.")
        key = self.keys[self._cursor % len(self.keys)]
        self._cursor += 1
        return key

    def __bool__(self) -> bool:
        return bool(self.keys)


def is_quota_error(error: Exception) -> bool:
    response = getattr(error, "response", None)
    if response is not None and getattr(response, "status_code", None) == 429:
        return True
    message = str(error).lower()
    return any(token in message for token in ("429", "rate limit", "quota", "resource exhausted"))


def call_with_key_rotation(pool: ApiKeyPool, operation: Any) -> dict[str, Any]:
    """Run one provider request, moving to the next key only for quota exhaustion."""
    last_error: Exception | None = None
    for attempt in range(len(pool.keys)):
        try:
            return operation(pool.next())
        except Exception as error:
            last_error = error
            if not is_quota_error(error) or attempt == len(pool.keys) - 1:
                raise
            print(
                f"  [{pool.provider} quota exhausted; rotating key {attempt + 2}/{len(pool.keys)}]",
                file=sys.stderr,
            )
    raise RuntimeError("AI key rotation failed.") from last_error


def load_dotenv_defaults() -> None:
    """Populate missing env keys from `.env.local` / `.env` without external deps."""
    for env_name in (".env.local", ".env"):
        env_path = REPO_ROOT / env_name
        if not env_path.is_file():
            continue
        for raw_line in env_path.read_text(encoding="utf-8", errors="ignore").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            key = key.strip()
            val = val.strip().strip('"').strip("'")
            if key and val and key not in os.environ:
                os.environ[key] = val


def load_subject_taxonomy(subject_slug: str) -> dict[str, Any]:
    data = json.loads(TAXONOMY_PATH.read_text(encoding="utf-8"))
    for subject in data["subjects"]:
        if subject["slug"] == subject_slug:
            return subject
    available = ", ".join(s["slug"] for s in data["subjects"])
    raise ValueError(f"Unknown subject '{subject_slug}'. Available: {available}")


def slugify(text: str, max_len: int = 64) -> str:
    cleaned = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return cleaned[:max_len].strip("-") or "question"


def render_pdf_pages(pdf_path: Path, pages_dir: Path, dpi: int = 250) -> list[Path]:
    pages_dir.mkdir(parents=True, exist_ok=True)
    existing = sorted(pages_dir.glob("page_*.png"))
    if existing:
        return existing

    if fitz is not None:
        doc = fitz.open(pdf_path)
        zoom = dpi / 72.0
        matrix = fitz.Matrix(zoom, zoom)
        rendered: list[Path] = []
        for idx, page in enumerate(doc, start=1):
            out_path = pages_dir / f"page_{idx:03d}.png"
            pix = page.get_pixmap(matrix=matrix, alpha=False)
            pix.save(str(out_path))
            rendered.append(out_path)
        return rendered

    pdftoppm = shutil.which("pdftoppm")
    if pdftoppm:
        prefix = pages_dir / "raw"
        subprocess.run(
            [pdftoppm, "-png", "-r", str(dpi), str(pdf_path), str(prefix)],
            check=True,
        )
        raw_files = sorted(
            pages_dir.glob("raw-*.png"),
            key=lambda p: int(p.stem.rsplit("-", 1)[-1]),
        )
        rendered = []
        for idx, raw_path in enumerate(raw_files, start=1):
            norm_path = pages_dir / f"page_{idx:03d}.png"
            raw_path.rename(norm_path)
            rendered.append(norm_path)
        if rendered:
            return rendered

    raise RuntimeError(
        "Neither PyMuPDF (`pip install pymupdf`) nor `pdftoppm` (`poppler-utils`) is available."
    )


def strip_json_fences(raw: str) -> str:
    text = raw.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    return text.strip()


def post_with_retry(
    url: str,
    *,
    params: dict[str, str] | None = None,
    headers: dict[str, str] | None = None,
    json_payload: dict[str, Any],
    timeout: int = 120,
    max_retries: int = 5,
) -> requests.Response:
    delay = 6.0
    for attempt in range(max_retries + 1):
        resp = requests.post(
            url,
            params=params,
            headers=headers,
            json=json_payload,
            timeout=timeout,
        )
        if resp.status_code in (429, 500, 502, 503, 504) and attempt < max_retries:
            retry_after = resp.headers.get("Retry-After")
            wait_s = float(retry_after) if retry_after and retry_after.isdigit() else delay
            print(
                f"  [rate-limit/transient {resp.status_code}] waiting {wait_s:.1f}s "
                f"(retry {attempt + 1}/{max_retries})...",
                file=sys.stderr,
            )
            time.sleep(wait_s)
            delay = min(delay * 2.0, 60.0)
            continue
        resp.raise_for_status()
        return resp
    raise RuntimeError("Exceeded max retries for API request.")


def call_gemini_json(
    api_key: str,
    model: str,
    prompt: str,
    image_paths: list[Path] | None = None,
    temperature: float = 0.1,
) -> dict[str, Any]:
    parts: list[dict[str, Any]] = [{"text": prompt}]
    for img_path in image_paths or []:
        b64 = base64.b64encode(img_path.read_bytes()).decode("ascii")
        parts.append(
            {
                "inline_data": {
                    "mime_type": "image/png",
                    "data": b64,
                }
            }
        )

    payload = {
        "contents": [{"parts": parts}],
        "generationConfig": {
            "temperature": temperature,
            "responseMimeType": "application/json",
        },
    }
    resp = post_with_retry(
        GEMINI_API_URL.format(model=model),
        params={"key": api_key},
        json_payload=payload,
        timeout=120,
    )
    body = resp.json()
    text = body["candidates"][0]["content"]["parts"][0]["text"]
    return json.loads(strip_json_fences(text))


def call_groq_json(
    api_key: str,
    model: str,
    prompt: str,
    temperature: float = 0.2,
) -> dict[str, Any]:
    payload = {
        "model": model,
        "temperature": temperature,
        "response_format": {"type": "json_object"},
        "messages": [
            {
                "role": "system",
                "content": (
                    "You are an expert academic exam educator. Return strictly valid JSON "
                    "matching the requested schema with no markdown code fences."
                ),
            },
            {"role": "user", "content": prompt},
        ],
    }
    resp = post_with_retry(
        GROQ_API_URL,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        },
        json_payload=payload,
        timeout=120,
    )
    body = resp.json()
    text = body["choices"][0]["message"]["content"]
    return json.loads(strip_json_fences(text))


def build_extraction_prompt(
    subject: dict[str, Any],
    page_numbers: list[int],
) -> str:
    unit_lines = "\n".join(
        f"- {u['code']}: {u['title']} (Topics: {'; '.join(u['topics'][:4])})"
        for u in subject["units"]
    )

    return f"""You are a precision academic exam-digitization parser for {subject['examType']} {subject['name']} ({subject['paperKind']}).
You are given consecutive rendered page images: pages {page_numbers}.

STRICT RULES:
1. Ignore all coaching headers, footers, phone numbers, URLs, ads, and page numbers.
2. Ignore non-English duplicate translations if pages are bilingual; output clean English.
3. Extract EVERY question whose question stem starts or appears cleanly across these pages. If a question spans from page {page_numbers[0]} into page {page_numbers[-1]}, merge it into ONE complete question object.
4. For Reading Comprehension (`Directions (Questions X-Y)`) or Data Interpretation (`table/chart + Questions X-Y`), emit a `groups` entry with a deterministic `groupKey` (e.g. `group_91_95`) and link each child question via `groupKey`.
5. Convert Match-the-Following (`LIST-I` / `LIST-II`) and tabular data into clean Markdown tables inside `stem` or `stimulusText`.
6. Convert mathematical/statistical expressions into clean LaTeX (`$...$` inline, `$$...$$` block).
7. If a question or shared stimulus contains a chart, graph, diagram, or non-table figure, set `visual.hasVisual = true`, `visual.pageNumber` (which page image it is on), and `visual.bbox` = `[ymin, xmin, ymax, xmax]` in normalized 0..1000 coordinates.
8. Assign `unitCode` ONLY from this closed enum:
{unit_lines}
9. Set `explanation` to null (explanations are generated separately after official answer-key matching).

Return ONLY valid JSON matching this schema:
{{
  "groups": [
    {{
      "groupKey": "string (e.g. group_91_95)",
      "title": "string | null",
      "stimulusText": "string (Markdown + LaTeX)",
      "visual": {{
        "hasVisual": false,
        "pageNumber": 1,
        "bbox": [0, 0, 0, 0],
        "alt": "string | null"
      }}
    }}
  ],
  "questions": [
    {{
      "questionNumber": 1,
      "externalQuestionId": "string | null (10-digit NTA ID if present)",
      "groupKey": "string | null",
      "questionType": "SINGLE_CHOICE | MULTI_STATEMENT | ASSERTION_REASON | MATCH_THE_FOLLOWING | SEQUENCE_ORDER | PASSAGE_BASED | DATA_INTERPRETATION",
      "unitCode": "UNIT_1 .. UNIT_10",
      "topic": "short topic label",
      "stem": "string (clean Markdown + LaTeX, without question number prefix)",
      "options": [
        {{
          "label": "1",
          "text": "string",
          "externalOptionId": "string | null"
        }}
      ],
      "visual": {{
        "hasVisual": false,
        "pageNumber": 1,
        "bbox": [0, 0, 0, 0],
        "alt": "string | null"
      }},
      "explanation": null
    }}
  ]
}}"""


def build_explanation_prompt(
    subject: dict[str, Any],
    batch: list[dict[str, Any]],
    groups: dict[str, dict[str, Any]],
) -> str:
    items = []
    for q in batch:
        grp = groups.get(q.get("groupKey") or "")
        items.append(
            {
                "key": q["slug"],
                "questionNumber": q.get("questionNumber"),
                "unitCode": q.get("unitCode"),
                "topic": q.get("topic"),
                "stimulusText": grp.get("stimulusText") if grp else None,
                "stem": q.get("stem"),
                "options": [
                    {"label": o.get("label"), "text": o.get("text")}
                    for o in q.get("options", [])
                ],
                "officialCorrectLabels": q.get("correctOptionIds", []),
                "answerStatus": q.get("answerStatus", "SINGLE"),
            }
        )

    return f"""Write clear, original, high-depth academic explanations for these {subject['examType']} {subject['name']} questions.
Each item ALREADY includes its official answer (`officialCorrectLabels`).
RULES:
1. Never copy third-party coaching text. Write concise, accurate ScholarBase explanations in clean Markdown (+ LaTeX `$...$` where helpful).
2. Explain WHY the official answer is correct (with concept/formula/rule) and briefly why the other options are incorrect.
3. If `answerStatus` is `"DROPPED"`, explain briefly why the official question was dropped/ambiguous.
4. Keep every explanation >= 120 characters so the page meets scholarly quality standards.

Questions:
{json.dumps(items, ensure_ascii=False)}

Return ONLY valid JSON:
{{
  "explanations": [
    {{
      "key": "matching question slug from input",
      "explanation": "Markdown explanation string"
    }}
  ]
}}"""


def crop_visual_webp(
    page_path: Path,
    bbox: list[int | float],
    out_path: Path,
    padding_px: int = 16,
) -> bool:
    if len(bbox) != 4:
        return False
    ymin, xmin, ymax, xmax = bbox
    if ymax <= ymin or xmax <= xmin:
        return False
    with Image.open(page_path) as img:
        w, h = img.size
        left = max(0, int((xmin / 1000.0) * w) - padding_px)
        top = max(0, int((ymin / 1000.0) * h) - padding_px)
        right = min(w, int((xmax / 1000.0) * w) + padding_px)
        bottom = min(h, int((ymax / 1000.0) * h) + padding_px)
        if right <= left + 10 or bottom <= top + 10:
            return False
        cropped = img.crop((left, top, right, bottom))
        out_path.parent.mkdir(parents=True, exist_ok=True)
        cropped.save(out_path, format="WEBP", quality=85, method=6)
        return True


def parse_answer_key_with_gemini(
    api_keys: ApiKeyPool,
    model: str,
    key_pages: list[Path],
    windows_dir: Path,
    delay_seconds: float,
    force: bool,
) -> dict[str, dict[str, Any]]:
    prompt = """Extract the complete Answer Key table from these PDF page image(s).
Support BOTH formats:
- Sequential Question Number (e.g. Q.No 1 -> (4))
- NTA 10-digit Question ID (e.g. 34212315762 -> 2, or 'D' for dropped, or '1,3' for multiple)

Return ONLY valid JSON:
{
  "entries": [
    {
      "questionNumber": 1,
      "externalQuestionId": "string | null",
      "correctLabels": ["4"],
      "answerStatus": "SINGLE | MULTIPLE | DROPPED"
    }
  ]
}"""
    merged: dict[str, dict[str, Any]] = {}
    for idx, page_path in enumerate(key_pages, start=1):
        cache_path = windows_dir / f"key_{idx:03d}.json"
        if cache_path.exists() and not force:
            result = json.loads(cache_path.read_text(encoding="utf-8"))
        else:
            result = call_with_key_rotation(
                api_keys,
                lambda key: call_gemini_json(key, model, prompt, [page_path]),
            )
            cache_path.write_text(json.dumps(result, indent=2, ensure_ascii=False), encoding="utf-8")
            if delay_seconds > 0:
                time.sleep(delay_seconds)
        for entry in result.get("entries", []):
            ext_id = entry.get("externalQuestionId")
            q_num = entry.get("questionNumber")
            lookup = f"id:{ext_id}" if ext_id else f"num:{q_num}"
            merged[lookup] = entry
    return merged


def normalize_question_number(value: Any) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int) and value > 0:
        return value
    if isinstance(value, str) and value.strip().isdigit():
        number = int(value.strip())
        return number if number > 0 else None
    return None


def merge_window_results(
    windows: list[dict[str, Any]],
) -> tuple[dict[str, dict[str, Any]], list[dict[str, Any]]]:
    groups_by_key: dict[str, dict[str, Any]] = {}
    questions_by_key: dict[str, dict[str, Any]] = {}

    for window in windows:
        for grp in window.get("groups", []):
            key = grp.get("groupKey")
            if not key:
                continue
            prev = groups_by_key.get(key)
            if not prev or len(grp.get("stimulusText", "")) > len(prev.get("stimulusText", "")):
                groups_by_key[key] = grp

        for q in window.get("questions", []):
            normalized_number = normalize_question_number(q.get("questionNumber"))
            if normalized_number is not None:
                q["questionNumber"] = normalized_number
            ext_id = q.get("externalQuestionId")
            q_num = normalized_number
            key = f"id:{ext_id}" if ext_id else f"num:{q_num}"
            prev = questions_by_key.get(key)
            if not prev:
                questions_by_key[key] = q
            else:
                prev_score = len(prev.get("stem", "")) + len(prev.get("options", [])) * 20
                cur_score = len(q.get("stem", "")) + len(q.get("options", [])) * 20
                if cur_score > prev_score:
                    questions_by_key[key] = q

    ordered = sorted(
        questions_by_key.values(),
        key=lambda item: (item.get("questionNumber") or 999999, item.get("externalQuestionId") or ""),
    )
    return groups_by_key, ordered


def generate_explanations(
    *,
    subject: dict[str, Any],
    groups: dict[str, dict[str, Any]],
    questions: list[dict[str, Any]],
    windows_dir: Path,
    explainer: str,
    gemini_keys: ApiKeyPool,
    gemini_model: str,
    groq_keys: ApiKeyPool,
    groq_model: str,
    batch_size: int,
    delay_seconds: float,
    force: bool,
) -> None:
    provider = explainer
    if provider == "auto":
        provider = "groq" if groq_keys else "gemini"

    if provider == "groq" and not groq_keys:
        raise RuntimeError("GROQ_API_KEY is required when --explainer=groq.")
    if provider == "gemini" and not gemini_keys:
        raise RuntimeError("GEMINI_API_KEY is required when --explainer=gemini.")

    print(f"Stage 2: Generating explanations via {provider} (batch size {batch_size})...")
    by_slug = {q["slug"]: q for q in questions}
    total_batches = (len(questions) + batch_size - 1) // batch_size

    for b_idx in range(total_batches):
        chunk = questions[b_idx * batch_size : (b_idx + 1) * batch_size]
        cache_path = windows_dir / f"explain_{b_idx + 1:03d}.json"
        if cache_path.exists() and not force:
            res = json.loads(cache_path.read_text(encoding="utf-8"))
        else:
            prompt = build_explanation_prompt(subject, chunk, groups)
            try:
                if provider == "groq":
                    res = call_with_key_rotation(
                        groq_keys,
                        lambda key: call_groq_json(key, groq_model, prompt),
                    )
                else:
                    res = call_with_key_rotation(
                        gemini_keys,
                        lambda key: call_gemini_json(key, gemini_model, prompt, None, temperature=0.2),
                    )
            except Exception as err:
                if explainer == "auto" and provider == "groq" and gemini_keys:
                    print(f"  [Groq fallback -> Gemini] {err}", file=sys.stderr)
                    res = call_with_key_rotation(
                        gemini_keys,
                        lambda key: call_gemini_json(key, gemini_model, prompt, None, temperature=0.2),
                    )
                else:
                    raise
            cache_path.write_text(json.dumps(res, indent=2, ensure_ascii=False), encoding="utf-8")
            if delay_seconds > 0 and b_idx + 1 < total_batches:
                time.sleep(delay_seconds)

        for item in res.get("explanations", []):
            target = by_slug.get(item.get("key", ""))
            if target and isinstance(item.get("explanation"), str) and item["explanation"].strip():
                target["explanation"] = item["explanation"].strip()


def write_review_html(
    out_dir: Path,
    paper_meta: dict[str, Any],
    groups: dict[str, dict[str, Any]],
    questions: list[dict[str, Any]],
) -> Path:
    cards: list[str] = []
    for q in questions:
        grp_html = ""
        if q.get("groupKey") and q["groupKey"] in groups:
            grp = groups[q["groupKey"]]
            img_tag = (
                f'<img src="{html.escape(grp["imageRelPath"])}" style="max-width:100%;border:1px solid #ddd;margin:8px 0;" />'
                if grp.get("imageRelPath")
                else ""
            )
            grp_html = (
                f'<details style="background:#f8fafc;padding:8px 12px;border-radius:6px;margin-bottom:8px;">'
                f'<summary><strong>Shared Passage / Stimulus ({html.escape(q["groupKey"])})</strong></summary>'
                f'<pre style="white-space:pre-wrap;font-family:inherit;">{html.escape(grp.get("stimulusText", ""))}</pre>'
                f'{img_tag}</details>'
            )

        q_img_tag = (
            f'<img src="{html.escape(q["imageRelPath"])}" style="max-width:100%;border:1px solid #ddd;margin:8px 0;" />'
            if q.get("imageRelPath")
            else ""
        )
        opts_html = "".join(
            f'<li style="margin:4px 0;{"font-weight:700;color:#15803d;" if opt["label"] in q.get("correctOptionIds", []) else ""}">'
            f'({html.escape(str(opt["label"]))}) {html.escape(opt["text"])}</li>'
            for opt in q.get("options", [])
        )
        exp_html = (
            f'<div style="margin-top:8px;padding:10px 12px;background:#f0fdf4;border-radius:6px;font-size:13px;">'
            f'<strong>Explanation:</strong><pre style="white-space:pre-wrap;font-family:inherit;margin:4px 0 0 0;">{html.escape(q["explanation"])}</pre></div>'
            if q.get("explanation")
            else ""
        )
        cards.append(
            f'<article style="border:1px solid #e2e8f0;border-radius:8px;padding:16px;margin-bottom:16px;">'
            f'<div style="font-size:12px;color:#475569;margin-bottom:6px;">'
            f'<strong>Q{q.get("questionNumber") or "?"}</strong> · {html.escape(q.get("unitCode", ""))} · '
            f'{html.escape(q.get("questionType", ""))} · Answer: <strong>{html.escape(", ".join(q.get("correctOptionIds", [])) or q.get("answerStatus", "UNMATCHED"))}</strong>'
            f'</div>'
            f'{grp_html}'
            f'<pre style="white-space:pre-wrap;font-family:inherit;margin:0 0 8px 0;">{html.escape(q.get("stem", ""))}</pre>'
            f'{q_img_tag}'
            f'<ul style="padding-left:20px;margin:8px 0;">{opts_html}</ul>'
            f'{exp_html}'
            f'</article>'
        )

    doc = f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8" /><title>{html.escape(paper_meta["title"])} — QA Review</title></head>
<body style="font-family:system-ui,sans-serif;max-width:900px;margin:24px auto;padding:0 16px;">
<h1>{html.escape(paper_meta["title"])}</h1>
<p>Subject: {html.escape(paper_meta["subjectSlug"])} | Extracted questions: {len(questions)}</p>
{"".join(cards)}
</body></html>"""
    review_path = out_dir / "review.html"
    review_path.write_text(doc, encoding="utf-8")
    return review_path


def question_completeness(questions: list[dict[str, Any]], expected: int) -> dict[str, Any]:
    numbered = {
        normalize_question_number(q.get("questionNumber"))
        for q in questions
        if normalize_question_number(q.get("questionNumber")) is not None
    }
    missing = [number for number in range(1, expected + 1) if number not in numbered]
    return {
        "expected": expected,
        "extracted": len(questions),
        "numbered": len(numbered),
        "missingQuestionNumbers": missing,
        "complete": len(questions) >= expected and not missing,
    }


def main() -> int:
    load_dotenv_defaults()
    parser = argparse.ArgumentParser(description="Extract PYQ PDF into structured JSON + cropped WebP visuals.")
    parser.add_argument("--pdf", required=True, type=Path, help="Path to PYQ PDF")
    parser.add_argument("--subject", required=True, help="Subject slug from syllabus_taxonomy.json")
    parser.add_argument("--paper-title", required=True, help="Human title for the paper")
    parser.add_argument("--year", type=int, default=None)
    parser.add_argument("--session", default=None)
    parser.add_argument("--shift", default=None)
    parser.add_argument("--answer-key-pdf", type=Path, default=None)
    parser.add_argument("--out-dir", required=True, type=Path)
    parser.add_argument("--model", default="gemini-2.5-flash", help="Gemini model for Vision (and optional explanations)")
    parser.add_argument("--groq-model", default="llama-3.3-70b-versatile", help="Groq text model for Stage 2 explanations")
    parser.add_argument("--explainer", choices=["auto", "groq", "gemini"], default="auto")
    parser.add_argument("--explain-batch-size", type=int, default=8)
    parser.add_argument("--dpi", type=int, default=250)
    parser.add_argument("--window-step", type=int, choices=[1, 2], default=1, help="1=overlapping 2-page windows, 2=non-overlapping")
    parser.add_argument("--delay", type=float, default=4.5, help="Seconds to pause between API calls")
    parser.add_argument("--max-pages", type=int, default=None, help="Limit pages for fast test runs")
    parser.add_argument(
        "--expected-questions",
        type=int,
        default=100,
        help="Expected numbered questions; extraction continues through every PDF page (default: 100)",
    )
    parser.add_argument("--with-explanations", action="store_true")
    parser.add_argument("--force", action="store_true", help="Ignore cached window JSON files")
    args = parser.parse_args()

    gemini_keys = ApiKeyPool("GEMINI_API_KEY")
    groq_keys = ApiKeyPool("GROQ_API_KEY")
    if not gemini_keys:
        print("Error: GEMINI_API_KEY (or GEMINI_API_KEY_1.._10) is not set.", file=sys.stderr)
        return 1

    subject = load_subject_taxonomy(args.subject)
    args.out_dir.mkdir(parents=True, exist_ok=True)
    pages_dir = args.out_dir / "pages"
    windows_dir = args.out_dir / "windows"
    windows_dir.mkdir(parents=True, exist_ok=True)

    print(f"Rendering {args.pdf} at {args.dpi} DPI...")
    page_paths = render_pdf_pages(args.pdf, pages_dir, dpi=args.dpi)
    if args.max_pages:
        page_paths = page_paths[: args.max_pages]

    windows: list[dict[str, Any]] = []
    idx = 0
    while idx < len(page_paths):
        batch = page_paths[idx : idx + 2]
        page_nums = [idx + 1 + offset for offset in range(len(batch))]
        cache_path = windows_dir / f"win_{page_nums[0]:03d}_{page_nums[-1]:03d}.json"
        if cache_path.exists() and not args.force:
            print(f"Loading cached pages {page_nums}...")
            window_data = json.loads(cache_path.read_text(encoding="utf-8"))
        else:
            print(f"Extracting pages {page_nums}...")
            prompt = build_extraction_prompt(subject, page_nums)
            window_data = call_with_key_rotation(
                gemini_keys,
                lambda key: call_gemini_json(key, args.model, prompt, batch),
            )
            for item in window_data.get("groups", []) + window_data.get("questions", []):
                vis = item.get("visual") or {}
                if vis.get("hasVisual") and isinstance(vis.get("pageNumber"), int):
                    pnum = vis["pageNumber"]
                    if pnum not in page_nums and 1 <= pnum <= len(page_nums):
                        vis["pageNumber"] = page_nums[pnum - 1]
            cache_path.write_text(json.dumps(window_data, indent=2, ensure_ascii=False), encoding="utf-8")
            if args.delay > 0 and idx + 2 < len(page_paths):
                time.sleep(args.delay)

        windows.append(window_data)
        if idx + 2 >= len(page_paths):
            break
        idx += args.window_step

    groups, questions = merge_window_results(windows)

    # Crop detected visuals into .webp
    for key, grp in groups.items():
        vis = grp.get("visual") or {}
        if vis.get("hasVisual") and vis.get("bbox") and vis.get("pageNumber"):
            p_idx = vis["pageNumber"] - 1
            if 0 <= p_idx < len(page_paths):
                rel = f"assets/{slugify(key)}.webp"
                if crop_visual_webp(page_paths[p_idx], vis["bbox"], args.out_dir / rel):
                    grp["imageRelPath"] = rel

    for q in questions:
        vis = q.get("visual") or {}
        q_id = q.get("externalQuestionId") or f"q{q.get('questionNumber', 0)}"
        if vis.get("hasVisual") and vis.get("bbox") and vis.get("pageNumber"):
            p_idx = vis["pageNumber"] - 1
            if 0 <= p_idx < len(page_paths):
                rel = f"assets/{slugify(str(q_id))}.webp"
                if crop_visual_webp(page_paths[p_idx], vis["bbox"], args.out_dir / rel):
                    q["imageRelPath"] = rel

    # Match answer key if provided
    if args.answer_key_pdf:
        print(f"Parsing answer key {args.answer_key_pdf}...")
        key_pages = render_pdf_pages(args.answer_key_pdf, args.out_dir / "key_pages", dpi=220)
        key_map = parse_answer_key_with_gemini(
            gemini_keys,
            args.model,
            key_pages,
            windows_dir,
            args.delay,
            args.force,
        )
        for q in questions:
            ext_id = q.get("externalQuestionId")
            q_num = q.get("questionNumber")
            entry = key_map.get(f"id:{ext_id}") if ext_id else key_map.get(f"num:{q_num}")
            if entry:
                q["correctOptionIds"] = entry.get("correctLabels", [])
                q["answerStatus"] = entry.get("answerStatus", "SINGLE")
            else:
                q["correctOptionIds"] = []
                q["answerStatus"] = "SINGLE"

    # Build canonical SEO slugs
    paper_slug = slugify(args.paper_title, max_len=48)
    cycle_key = slugify(
        "-".join(
            value
            for value in (args.subject, str(args.year or ""), args.session or "", args.shift or "")
            if value
        ),
        max_len=96,
    )
    for q in questions:
        q_num = q.get("questionNumber") or q.get("externalQuestionId") or "x"
        stem_slug = slugify(q.get("stem", ""), max_len=48)
        q["slug"] = f"{paper_slug}-{stem_slug}-q{q_num}"

    # Stage 2: Generate verified explanations after official key matching
    if args.with_explanations and questions:
        generate_explanations(
            subject=subject,
            groups=groups,
            questions=questions,
            windows_dir=windows_dir,
            explainer=args.explainer,
            gemini_keys=gemini_keys,
            gemini_model=args.model,
            groq_keys=groq_keys,
            groq_model=args.groq_model,
            batch_size=args.explain_batch_size,
            delay_seconds=args.delay,
            force=args.force,
        )

    paper_meta = {
        "title": args.paper_title,
        "slug": paper_slug,
        "examType": subject["examType"],
        "paperKind": subject["paperKind"],
        "subjectSlug": subject["slug"],
        "year": args.year,
        "session": args.session,
        "shift": args.shift,
        "cycleKey": cycle_key,
    }
    output = {
        "paper": paper_meta,
        "groups": list(groups.values()),
        "questions": questions,
        "extraction": question_completeness(questions, args.expected_questions),
    }
    json_path = args.out_dir / "extracted.json"
    json_path.write_text(json.dumps(output, indent=2, ensure_ascii=False), encoding="utf-8")
    review_path = write_review_html(args.out_dir, paper_meta, groups, questions)

    completeness = output["extraction"]
    if not completeness["complete"]:
        missing = completeness["missingQuestionNumbers"]
        suffix = f" Missing: {missing}" if missing else ""
        print(
            f"WARNING: extracted {len(questions)}/{args.expected_questions} numbered questions.{suffix}",
            file=sys.stderr,
        )
    print(f"Done! Extracted {len(questions)} questions ({len(groups)} groups).")
    print(f"JSON: {json_path}")
    print(f"QA Preview: {review_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
