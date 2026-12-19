#!/usr/bin/env python3
"""
Zero-budget UGC-NET / SET / BET PYQ PDF extractor.

Two-stage free-tier pipeline:
1. Render PDF pages to high-res PNGs via PyMuPDF (`fitz`) or `pdftoppm` fallback.
2. Stage 1 (Vision): Run sliding-window extraction via Gemini Flash
   (`GEMINI_API_KEY_1.._20`; the primary `GEMINI_API_KEY` is reserved for the app)
   with per-window disk checkpoints (`windows/`), numbered-key round robin, per-key
   cooldowns, strict JSON output, closed-enum syllabus unit tagging, and bounding-box detection.
   Free-tier quotas are per Google *project* / Groq *organization*, not per key, so a 429
   never retries the same key: daily-quota keys are shelved for the run, minute-quota keys
   cool down for Retry-After, and the run fails fast (checkpoints intact) when the pool is spent.
3. Crop detected figures/graphs/charts using Pillow into compressed `.webp` files.
4. Optionally parse and join an official Answer Key PDF (supporting both sequential
   Q. No. -> (1)..(4) keys and NTA 10-digit Question ID -> Correct Opt_ID / 'D' keys).
   Born-digital keys are first parsed deterministically from the PDF text layer
   (0 API calls, count-validated against `--expected-questions`); vision is the fallback.
5. Stage 2 (Optional Explanations): After Answer Key matching locks in verified keys,
   generate original explanations in batches (`--with-explanations`) via Groq
   (`GROQ_API_KEY_1.._20`) or Gemini (`--explainer auto|groq|gemini`), preserving Gemini's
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
MAX_NUMBERED_KEYS = 20


class ProviderQuotaError(RuntimeError):
    """A provider 429. `scope` is "day" (another key in the same project/org will
    also fail, but a different project/org may succeed) or "minute" (Retry-After)."""

    def __init__(
        self,
        provider: str,
        message: str,
        *,
        scope: str = "minute",
        retry_after_s: float | None = None,
    ) -> None:
        super().__init__(message)
        self.provider = provider
        self.scope = scope
        self.retry_after_s = retry_after_s


class EmptyCompletionError(RuntimeError):
    """Provider returned HTTP 200 with no completion text (safety block,
    empty candidate, truncated stream). Another key/model may answer."""


class AllKeysExhaustedError(RuntimeError):
    """Every key is day-exhausted or cooling down. `retry_after_s` is set only
    when a minute-cooldown key will become usable again shortly."""

    def __init__(
        self,
        provider: str,
        message: str,
        *,
        retry_after_s: float | None = None,
    ) -> None:
        super().__init__(message)
        self.provider = provider
        self.retry_after_s = retry_after_s


def parse_retry_after_s(headers: Any, body_text: str) -> float | None:
    raw = headers.get("Retry-After") if headers else None
    if raw is not None and str(raw).strip().isdigit():
        return float(str(raw).strip())
    match = re.search(r'"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"', body_text or "")
    if match:
        return float(match.group(1))
    match = re.search(r"try again in (\d+(?:\.\d+)?)s", body_text or "", re.IGNORECASE)
    return float(match.group(1)) if match else None


def classify_quota_scope(body_text: str) -> str:
    """Gemini names quota metrics (..._per_day_per_...); Groq says "requests/day"."""
    if re.search(
        r"PerDay|per_day|per-day|requests/day|tokens/day|daily limit",
        body_text or "",
        re.IGNORECASE,
    ):
        return "day"
    return "minute"


class ApiKeyPool:
    """Process-local round-robin pool mirroring `src/lib/ai-keys.ts` cooldown semantics.

    Keys that answer a daily-quota 429 are shelved for the rest of the run;
    minute-quota keys cool down for Retry-After. `next()` never hands out a
    shelved/cooling key while another is available, and paces reuse of one key
    to the configured requests-per-minute budget.
    """

    def __init__(self, env_prefix: str) -> None:
        self.provider = env_prefix.removesuffix("_API_KEY").lower()
        self.keys = self._read_keys(env_prefix)
        self._cursor = 0
        self._cooldown_until: dict[str, float] = {}
        self._day_exhausted: set[str] = set()
        self._last_call_at: dict[str, float] = {}
        self.calls: dict[str, int] = {key: 0 for key in self.keys}
        self.min_interval_s = 0.0

    @staticmethod
    def _read_keys(env_prefix: str) -> list[str]:
        """The NUMBERED keys only (`GEMINI_API_KEY_1` … `_20`).

        The primary `GEMINI_API_KEY` / `GROQ_API_KEY` belongs to the deployed
        app: scripts run unattended and would spend the per-minute quota that
        user-facing requests need. The app applies the same split with
        `AiKeyScope = "background"` in `src/lib/ai-keys.ts`.
        """
        values: list[str] = []
        for idx in range(1, MAX_NUMBERED_KEYS + 1):
            value = os.environ.get(f"{env_prefix}_{idx}", "").strip()
            if value and value not in values:
                values.append(value)
        return values

    def configure_pacing(self, requests_per_minute: float) -> None:
        self.min_interval_s = (
            60.0 / requests_per_minute
            if requests_per_minute and requests_per_minute > 0
            else 0.0
        )

    def mark_cooldown(self, key: str, seconds: float) -> None:
        self._cooldown_until[key] = time.monotonic() + max(0.0, seconds)

    def mark_day_exhausted(self, key: str) -> None:
        self._day_exhausted.add(key)

    def next(self) -> str:
        if not self.keys:
            raise RuntimeError(f"No {self.provider} API keys are configured.")
        now = time.monotonic()
        available = [
            key
            for key in self.keys
            if key not in self._day_exhausted
            and self._cooldown_until.get(key, 0.0) <= now
        ]
        if not available:
            if len(self._day_exhausted) >= len(self.keys):
                raise AllKeysExhaustedError(
                    self.provider,
                    f"All {len(self.keys)} {self.provider} keys exhausted today's quota "
                    "in this run. Re-run later (Gemini resets midnight Pacific, Groq "
                    "midnight UTC); cached windows are reused.",
                )
            wait_s = (
                min(
                    self._cooldown_until[key]
                    for key in self.keys
                    if key not in self._day_exhausted
                )
                - now
            )
            raise AllKeysExhaustedError(
                self.provider,
                f"All available {self.provider} keys are cooling down.",
                retry_after_s=max(0.0, wait_s),
            )
        key = available[0]
        for offset in range(len(self.keys)):
            candidate = self.keys[(self._cursor + offset) % len(self.keys)]
            if candidate in available:
                key = candidate
                self._cursor = (self._cursor + offset + 1) % len(self.keys)
                break
        if self.min_interval_s > 0 and key in self._last_call_at:
            wait = self.min_interval_s - (time.monotonic() - self._last_call_at[key])
            if wait > 0:
                time.sleep(wait)
        self._last_call_at[key] = time.monotonic()
        self.calls[key] = self.calls.get(key, 0) + 1
        return key

    def stats_by_index(self) -> dict[str, int]:
        """Per-key call counts by pool index (never key material)."""
        return {
            f"key_{idx}": self.calls.get(key, 0) for idx, key in enumerate(self.keys)
        }

    def __bool__(self) -> bool:
        return bool(self.keys)


def is_quota_error(error: Exception) -> bool:
    if isinstance(error, ProviderQuotaError):
        return True
    response = getattr(error, "response", None)
    if response is not None and getattr(response, "status_code", None) == 429:
        return True
    message = str(error).lower()
    return any(token in message for token in ("429", "rate limit", "quota", "resource exhausted"))


def is_rotation_worthy(error: Exception) -> bool:
    """Quota errors, timeouts, 5xx, empty completions, and malformed JSON may
    succeed on another key's project/org. Anything else (400 bad request)
    fails identically everywhere."""
    if is_quota_error(error):
        return True
    if isinstance(error, json.JSONDecodeError):
        return True
    if isinstance(error, EmptyCompletionError):
        return True
    if isinstance(
        error, (requests.exceptions.Timeout, requests.exceptions.ConnectionError)
    ):
        return True
    response = getattr(error, "response", None)
    status = getattr(response, "status_code", 0) or 0
    # A revoked/deleted key project answers 401/403: another configured key may
    # still be valid, so rotate instead of aborting the whole extraction.
    if status in (401, 403):
        return True
    if status >= 500:
        return True
    # Groq answers per-organization TPM/token bursts with HTTP 400 (not 429);
    # another organization key usually has headroom. Gemini 400s stay fatal.
    if response is not None and getattr(response, "status_code", None) == 400:
        url = getattr(getattr(response, "request", None), "url", "") or ""
        return "groq.com" in url
    return False


def call_with_key_rotation(pool: ApiKeyPool, operation: Any) -> dict[str, Any]:
    """Run one provider request, rotating keys on quota errors only.

    A daily-quota 429 shelves that key for the run; a minute-quota 429 cools it
    for Retry-After. When every key is spent the run fails fast with
    `AllKeysExhaustedError` instead of burning quota on same-key retries —
    disk checkpoints already written make the next run a cheap resume.
    """
    last_error: Exception | None = None
    max_attempts = len(pool.keys) + 2
    for attempt in range(max_attempts):
        try:
            key = pool.next()
        except AllKeysExhaustedError as err:
            if err.retry_after_s is not None and attempt < max_attempts - 1:
                wait = min(err.retry_after_s, 120.0)
                print(
                    f"  [{pool.provider} all keys cooling; waiting {wait:.1f}s...]",
                    file=sys.stderr,
                )
                time.sleep(wait)
                continue
            raise
        try:
            return operation(key)
        except ProviderQuotaError as err:
            last_error = err
            if err.scope == "day":
                pool.mark_day_exhausted(key)
                print(
                    f"  [{pool.provider} daily quota exhausted on this key; rotating "
                    f"(attempt {attempt + 2}/{max_attempts})]",
                    file=sys.stderr,
                )
            else:
                cooldown = err.retry_after_s or 60.0
                pool.mark_cooldown(key, cooldown)
                print(
                    f"  [{pool.provider} rate limited; cooling key {cooldown:.0f}s and rotating]",
                    file=sys.stderr,
                )
        except Exception as err:
            if not is_rotation_worthy(err):
                raise
            last_error = err
            pool.mark_cooldown(key, 60.0)
            print(
                f"  [{pool.provider} {type(err).__name__}; cooling key 60s and rotating]",
                file=sys.stderr,
            )
    raise AllKeysExhaustedError(
        pool.provider,
        f"All {pool.provider} keys exhausted their quota for this request.",
    ) from last_error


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


def repair_json(text: str) -> str:
    """Fix common invalid JSON escape sequences returned by LLMs.

    JSON only allows \\", \\\\, \\/, \\b, \\f, \\n, \\r, \\t, \\uXXXX.
    Anything like \\escape, \\s, \\- etc. is invalid; drop the backslash.
    """

    def _fix_invalid_escape(match: re.Match[str]) -> str:
        ch = match.group(0)[1]
        if ch in {'"', "\\", "/", "b", "f", "n", "r", "t"}:
            return match.group(0)
        if ch == "u":
            # Only keep \\u if followed by exactly 4 hex digits
            rest = match.group(0)[2:]
            if len(rest) >= 4 and all(c in "0123456789abcdefABCDEF" for c in rest[:4]):
                return match.group(0)[:6]  # \\uXXXX
            return ""  # drop \\u with fewer than 4 hex digits
        return ch  # drop the backslash before an invalid escape char

    text = re.sub(r"\\[^\"]", _fix_invalid_escape, text)
    return text


def parse_llm_json(text: str) -> dict[str, Any]:
    """Parse LLM JSON output, repairing invalid escapes on the first failure."""
    cleaned = strip_json_fences(text)
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        repaired = repair_json(cleaned)
        return json.loads(repaired)


def post_with_retry(
    url: str,
    *,
    params: dict[str, str] | None = None,
    headers: dict[str, str] | None = None,
    json_payload: dict[str, Any],
    timeout: int = 120,
    max_retries: int = 5,
    provider: str = "api",
) -> requests.Response:
    """POST with backoff for transient failures only.

    A 429 is never retried on the same key (that burned ~150s and 6 quota-counted
    attempts per key before rotation even saw it): it raises `ProviderQuotaError`
    immediately so `call_with_key_rotation` can shelve/cool the key and move on.
    Timeouts get one same-key retry and 5xx two; after that the error propagates
    to key rotation, which tries another project/org instead of burning minutes
    on one hanging key.
    """
    delay = 6.0
    timeout_retries = 0
    server_retries = 0
    for attempt in range(max_retries + 1):
        try:
            resp = requests.post(
                url,
                params=params,
                headers=headers,
                json=json_payload,
                timeout=timeout,
            )
        except (requests.exceptions.Timeout, requests.exceptions.ConnectionError) as err:
            if timeout_retries < min(max_retries, 1):
                timeout_retries += 1
                print(
                    f"  [{type(err).__name__}] waiting {delay:.1f}s "
                    f"(retry {timeout_retries}/{min(max_retries, 1)})...",
                    file=sys.stderr,
                )
                time.sleep(delay)
                delay = min(delay * 2.0, 60.0)
                continue
            raise
        if resp.status_code == 429:
            body = resp.text or ""
            raise ProviderQuotaError(
                provider,
                f"{provider} 429: {body[:300]}",
                scope=classify_quota_scope(body),
                retry_after_s=parse_retry_after_s(resp.headers, body),
            )
        if resp.status_code in (500, 502, 503, 504) and server_retries < min(max_retries, 2):
            server_retries += 1
            wait_s = parse_retry_after_s(resp.headers, resp.text or "") or delay
            print(
                f"  [transient {resp.status_code}] waiting {wait_s:.1f}s "
                f"(retry {server_retries}/{min(max_retries, 2)})...",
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
        timeout=180,
        provider="gemini",
    )
    body = resp.json()
    try:
        text = body["candidates"][0]["content"]["parts"][0]["text"]
    except (KeyError, IndexError, TypeError):
        raise EmptyCompletionError(
            f"gemini empty completion: {str(body)[:300]}"
        ) from None
    return parse_llm_json(text)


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
    if model.startswith("openai/gpt-oss"):
        # Reasoning tokens otherwise eat the completion budget before JSON.
        payload["reasoning_effort"] = "low"
    resp = post_with_retry(
        GROQ_API_URL,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        },
        json_payload=payload,
        timeout=120,
        provider="groq",
    )
    body = resp.json()
    try:
        text = body["choices"][0]["message"]["content"]
    except (KeyError, IndexError, TypeError):
        raise EmptyCompletionError(
            f"groq empty completion: {str(body)[:300]}"
        ) from None
    return parse_llm_json(text)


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


_DROPPED_PHRASES = (
    "no valid option",
    "no unique complete option",
    "no unique option",
    "no complete option",
)


def _parse_answer_token(token: str) -> tuple[list[str], str] | None:
    """Parse one answer-key token into (correctLabels, answerStatus), or None."""
    text = token.strip().strip(",")
    lowered = text.lower()
    if lowered in {"drop", "dropped"} or any(
        phrase in lowered for phrase in _DROPPED_PHRASES
    ):
        return ([], "DROPPED")
    inner = text.strip("()").strip()
    if inner.upper() == "D":
        # Official keys: 'D' = dropped. Letter-option coaching tables use
        # A-D as option labels instead; parse_answer_key_text remaps those
        # when A/B/C answers prove the table is letter-based.
        return ([], "DROPPED")
    if inner.upper() in {"A", "B", "C"}:
        return ([str(ord(inner.upper()) - 64)], "SINGLE")
    if re.fullmatch(r"\d+(?:\s*,\s*\d+)+", inner):
        return ([part.strip() for part in inner.split(",")], "MULTIPLE")
    if re.fullmatch(r"\d+", inner):
        return ([inner], "SINGLE")
    return None


def parse_answer_key_text(
    text: str,
    expected_questions: int | None = None,
) -> list[dict[str, Any]] | None:
    """Deterministically parse a born-digital answer-key PDF's text layer.

    Handles both layouts the vision prompt supports — sequential Q.No -> (n)
    and NTA 10-digit Question ID -> Opt_ID/'D' — including dropped
    ("No valid option") and multiple ("(1,3)") answers. Returns None unless
    the entry count exactly matches `expected_questions` (when given), so any
    doubtful layout falls back to vision instead of silently misjoining keys.
    """
    tokens = [line.strip() for line in text.splitlines() if line.strip()]
    entries: list[dict[str, Any]] = []
    seen: set[str] = set()
    saw_letter_answer = False
    dropped_via_d: set[str] = set()
    idx = 0
    while idx < len(tokens):
        token = tokens[idx]
        ans_idx = idx + 1
        if ans_idx < len(tokens) and tokens[ans_idx] in {"->", ":", "="}:
            ans_idx += 1
        parsed = _parse_answer_token(tokens[ans_idx]) if ans_idx < len(tokens) else None
        if parsed is None:
            idx += 1
            continue
        labels, status = parsed
        ans_inner = tokens[ans_idx].strip().strip("()").strip().upper()
        if ans_inner in {"A", "B", "C"}:
            saw_letter_answer = True
        if re.fullmatch(r"\d{10,11}", token):  # prompt docs say 10-digit; its example ID has 11
            lookup = f"id:{token}"
            entry: dict[str, Any] = {
                "questionNumber": None,
                "externalQuestionId": token,
                "correctLabels": labels,
                "answerStatus": status,
            }
        elif re.fullmatch(r"\d{1,3}", token) and 1 <= int(token) <= 300:
            lookup = f"num:{int(token)}"
            entry = {
                "questionNumber": int(token),
                "externalQuestionId": None,
                "correctLabels": labels,
                "answerStatus": status,
            }
        else:
            idx += 1
            continue
        if lookup in seen:
            idx = ans_idx + 1
            continue
        seen.add(lookup)
        if status == "DROPPED" and ans_inner == "D":
            dropped_via_d.add(lookup)
        entries.append(entry)
        idx = ans_idx + 1
    if saw_letter_answer:
        # Letter-option table: bare 'D' meant option 4, not dropped.
        for entry in entries:
            lookup = (
                f"id:{entry['externalQuestionId']}"
                if entry.get("externalQuestionId")
                else f"num:{entry.get('questionNumber')}"
            )
            if lookup in dropped_via_d:
                entry["correctLabels"] = ["4"]
                entry["answerStatus"] = "SINGLE"
    if len(entries) < 2:
        return None
    if expected_questions is not None and len(entries) != expected_questions:
        return None
    return entries


def try_parse_answer_key_text(
    pdf_path: Path,
    expected_questions: int | None,
) -> list[dict[str, Any]] | None:
    if fitz is None:
        return None
    try:
        with fitz.open(pdf_path) as doc:
            text = "\n".join(page.get_text() for page in doc)
    except Exception:
        return None
    return parse_answer_key_text(text, expected_questions)


def _entries_to_key_map(
    entries: list[dict[str, Any]],
) -> dict[str, dict[str, Any]]:
    merged: dict[str, dict[str, Any]] = {}
    for entry in entries:
        ext_id = entry.get("externalQuestionId")
        lookup = f"id:{ext_id}" if ext_id else f"num:{entry.get('questionNumber')}"
        merged[lookup] = entry
    return merged


def parse_answer_key_with_gemini(
    api_keys: ApiKeyPool,
    model: str,
    key_pages: list[Path],
    windows_dir: Path,
    delay_seconds: float,
    force: bool,
    key_pdf_path: Path | None = None,
    expected_questions: int | None = None,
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
    # Text-first: born-digital keys need zero API calls. The count check inside
    # parse_answer_key_text makes a doubtful layout fall through to vision.
    text_cache_path = windows_dir / "key_text.json"
    if text_cache_path.exists() and not force:
        cached = json.loads(text_cache_path.read_text(encoding="utf-8"))
        print(f"Loading cached text-parsed answer key ({len(cached.get('entries', []))} entries)...")
        return _entries_to_key_map(cached.get("entries", []))
    if key_pdf_path is not None:
        text_entries = try_parse_answer_key_text(key_pdf_path, expected_questions)
        if text_entries is not None:
            text_cache_path.write_text(
                json.dumps({"source": "text", "entries": text_entries}, indent=2, ensure_ascii=False),
                encoding="utf-8",
            )
            print(
                f"Answer key parsed from PDF text layer ({len(text_entries)} entries, 0 API calls)."
            )
            return _entries_to_key_map(text_entries)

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
        merged.update(_entries_to_key_map(result.get("entries", [])))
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

    # Drop unnumbered duplicates: a window can emit an item with neither
    # questionNumber nor externalQuestionId for a question another window
    # numbered correctly; both would otherwise merge (51 items for a 50Q paper).
    unnumbered = questions_by_key.get("num:None")
    if unnumbered is not None:
        def _norm_stem(value: Any) -> str:
            return " ".join(str(value or "").split()).strip().lower()

        unnumbered_stem = _norm_stem(unnumbered.get("stem"))
        if any(
            key != "num:None" and _norm_stem(q.get("stem")) == unnumbered_stem
            for key, q in questions_by_key.items()
        ):
            del questions_by_key["num:None"]

    # Two overlapping windows can emit the same question once with its NTA
    # Question Id and once without it (the model skipped the header), which
    # survive as id:... and num:... keys. When a no-id copy repeats the number
    # and stem of an id-bearing copy, keep only the id-bearing one.
    def _stem_tokens(value: Any) -> set[str]:
        return set(re.findall(r"[a-z0-9]+", str(value or "").lower()))

    by_number: dict[int, list[tuple[str, dict[str, Any]]]] = {}
    for key, q in questions_by_key.items():
        number = q.get("questionNumber")
        if isinstance(number, int):
            by_number.setdefault(number, []).append((key, q))
    drop_keys: set[str] = set()
    for number, items in by_number.items():
        with_ids = [(k, q) for k, q in items if q.get("externalQuestionId")]
        without_ids = [(k, q) for k, q in items if not q.get("externalQuestionId")]
        if not with_ids or not without_ids:
            continue
        for no_key, no_q in without_ids:
            no_tokens = _stem_tokens(no_q.get("stem"))
            if not no_tokens:
                continue
            for _, with_q in with_ids:
                with_tokens = _stem_tokens(with_q.get("stem"))
                if not with_tokens:
                    continue
                overlap = len(no_tokens & with_tokens) / max(1, min(len(no_tokens), len(with_tokens)))
                if overlap >= 0.6:
                    drop_keys.add(no_key)
                    break
    for key in drop_keys:
        questions_by_key.pop(key, None)

    ordered = sorted(
        questions_by_key.values(),
        key=lambda item: (item.get("questionNumber") or 999999, item.get("externalQuestionId") or ""),
    )

    # Canonicalize groups with identical stimulus text: multi-window merges
    # invent several keys for one passage/table (group_46_50, group_46_48,
    # group_comprehension_48_50...). Keep the most-referenced key per
    # stimulus, remap questions onto it, then drop groups no question
    # references (import would otherwise create orphan QuestionGroup rows).
    ref_counts: dict[str, int] = {}
    for q in ordered:
        gk = q.get("groupKey")
        if gk:
            ref_counts[gk] = ref_counts.get(gk, 0) + 1
    stimulus_to_keys: dict[str, list[str]] = {}
    for gk, grp in groups_by_key.items():
        stimulus_to_keys.setdefault(grp.get("stimulusText") or "", []).append(gk)
    remap: dict[str, str] = {}
    for keys in stimulus_to_keys.values():
        if len(keys) < 2:
            continue
        canonical = sorted(keys, key=lambda k: (-ref_counts.get(k, 0), k))[0]
        for k in keys:
            if k != canonical:
                remap[k] = canonical
    if remap:
        for q in ordered:
            if q.get("groupKey") in remap:
                q["groupKey"] = remap[q["groupKey"]]
        groups_by_key = {k: v for k, v in groups_by_key.items() if k not in remap}
    referenced = {q.get("groupKey") for q in ordered if q.get("groupKey")}
    groups_by_key = {k: v for k, v in groups_by_key.items() if k in referenced}
    return groups_by_key, ordered


def explain_cache_path(windows_dir: Path, batch_size: int, batch_idx: int) -> Path:
    """Batch size is part of the filename: chunk boundaries change with it, and
    a stale cache from another batch size would map explanations to wrong questions."""
    return windows_dir / f"explain_b{batch_size}_{batch_idx:03d}.json"


def explanation_items(res: Any) -> list[dict[str, Any]]:
    """Normalize an explanation response: models inconsistently return either
    {"explanations": [...]} (the requested schema) or a bare JSON array."""
    if isinstance(res, list):
        items = res
    elif isinstance(res, dict):
        items = res.get("explanations", [])
    else:
        return []
    return [item for item in items if isinstance(item, dict)]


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
        raise RuntimeError("GROQ_API_KEY_1.._20 is required when --explainer=groq.")
    if provider == "gemini" and not gemini_keys:
        raise RuntimeError("GEMINI_API_KEY_1.._20 is required when --explainer=gemini.")

    print(f"Stage 2: Generating explanations via {provider} (batch size {batch_size})...")
    by_slug = {q["slug"]: q for q in questions}
    total_batches = (len(questions) + batch_size - 1) // batch_size

    def apply_explanations(res: Any) -> None:
        for item in explanation_items(res):
            target = by_slug.get(item.get("key", ""))
            if target and isinstance(item.get("explanation"), str) and item["explanation"].strip():
                target["explanation"] = item["explanation"].strip()

    for b_idx in range(total_batches):
        chunk = questions[b_idx * batch_size : (b_idx + 1) * batch_size]
        cache_path = explain_cache_path(windows_dir, batch_size, b_idx + 1)
        # Questions without an official answer cannot be explained.
        needed = sum(1 for q in chunk if q.get("correctOptionIds"))
        if cache_path.exists() and not force:
            res = json.loads(cache_path.read_text(encoding="utf-8"))
            apply_explanations(res)
            have = sum(1 for q in chunk if q.get("explanation") or not q.get("correctOptionIds"))
            if have >= len(chunk) or needed == 0:
                continue
            # A partial answer was cached before: regenerate instead of
            # keeping the gap forever.
            print(
                f"  [explain cache incomplete {have}/{len(chunk)}; regenerating batch {b_idx + 1}]",
                file=sys.stderr,
            )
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
        apply_explanations(res)
        if delay_seconds > 0 and b_idx + 1 < total_batches:
            time.sleep(delay_seconds)


MARKDOWN_TABLE_DIVIDER = re.compile(r"\|\s*:?-{3,}")
ASSERTION_REASON_INLINE = re.compile(
    r"Assertion\s*['\"‘’]?\(?A\)?['\"‘’]?\s*\**\s*:[^\n]*\bReasons?\s*['\"‘’]?\(?R\)?['\"‘’]?\s*\**\s*:",
    re.IGNORECASE,
)


def match_lists_without_tables(questions: list[dict[str, Any]]) -> list[Any]:
    """Question numbers whose MATCH_THE_FOLLOWING stem is still flat text.

    The importer normalizes these into two-column tables, so this is a review
    signal rather than a hard failure: a flat list usually means the model
    ignored the table instruction and the pairing deserves a human look.
    """
    return [
        q.get("questionNumber")
        for q in questions
        if q.get("questionType") == "MATCH_THE_FOLLOWING"
        and not MARKDOWN_TABLE_DIVIDER.search(str(q.get("stem") or ""))
    ]


def assertion_reasons_without_breaks(questions: list[dict[str, Any]]) -> list[Any]:
    """Question numbers whose Assertion and Reason share one line."""
    return [
        q.get("questionNumber")
        for q in questions
        if q.get("questionType") == "ASSERTION_REASON"
        and ASSERTION_REASON_INLINE.search(str(q.get("stem") or ""))
    ]


LETTER_TO_POSITION = {"A": "1", "B": "2", "C": "3", "D": "4"}


def normalize_answer_labels(questions: list[dict[str, Any]]) -> int:
    """Align option labels and key letters across a paper.

    Older UGC-NET papers print options as 1-4 while the answer key uses A-D
    (A=1 … D=4); the model also mixes both styles inside one paper. When any
    question uses numeric labels, letter-labelled questions are relabelled to
    positions so one paper renders consistently and "C" never points at
    nothing. Fully letter-labelled papers keep their letters.
    Returns the number of questions changed.
    """
    label_sets = [
        {str(o.get("label")) for o in q.get("options") or []} for q in questions
    ]
    any_numeric = any(labels and labels <= set("1234") for labels in label_sets)
    changed = 0
    for q, labels in zip(questions, label_sets):
        if not labels:
            continue
        correct = [str(c) for c in q.get("correctOptionIds") or []]
        if any_numeric and labels <= set("ABCD"):
            for o in q["options"]:
                o["label"] = LETTER_TO_POSITION.get(str(o["label"]), o["label"])
            if correct and all(c in LETTER_TO_POSITION for c in correct):
                q["correctOptionIds"] = [LETTER_TO_POSITION[c] for c in correct]
            changed += 1
        elif labels <= set("1234") and correct and all(c in LETTER_TO_POSITION for c in correct):
            q["correctOptionIds"] = [LETTER_TO_POSITION[c] for c in correct]
            changed += 1
    return changed


def write_review_html(
    out_dir: Path,
    paper_meta: dict[str, Any],
    groups: dict[str, dict[str, Any]],
    questions: list[dict[str, Any]],
) -> Path:
    flat_match_lists = match_lists_without_tables(questions)
    inline_assertions = assertion_reasons_without_breaks(questions)
    quality_notes = []
    if flat_match_lists:
        quality_notes.append(
            f"<strong>Match-the-following without a Markdown table ({len(flat_match_lists)}):</strong> "
            f"{html.escape(', '.join(str(n) for n in flat_match_lists))}. "
            f"import-pyq.mjs normalizes these on import, but check the source if the pairing looks wrong."
        )
    if inline_assertions:
        quality_notes.append(
            f"<strong>Assertion/Reason on one line ({len(inline_assertions)}):</strong> "
            f"{html.escape(', '.join(str(n) for n in inline_assertions))}. "
            f"import-pyq.mjs splits these on import, but check the source if the labels look wrong."
        )
    flat_match_html = "".join(
        f'<p style="background:#fef3c7;border:1px solid #f59e0b;border-radius:6px;padding:10px 12px;">{note}</p>'
        for note in quality_notes
    )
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
{flat_match_html}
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


def renumber_paper_two_offset(
    questions: list[dict[str, Any]], expected: int | None
) -> int:
    """NTA paper-2 booklets number questions 51-150 while keys use 1-100.

    When every extracted number sits in 51-150 for a 100-question paper,
    shift them down by 50 so slug/completeness/answer matching agree with the
    key. Returns the offset applied (0 when numbering is already 1-based).
    """
    if expected != 100:
        return 0
    numbers = [
        normalize_question_number(q.get("questionNumber"))
        for q in questions
    ]
    numbered = [n for n in numbers if n is not None]
    if not numbered or min(numbered) < 51 or max(numbered) > 150:
        return 0
    for q, n in zip(questions, numbers):
        if n is not None:
            q["questionNumber"] = n - 50
    return 50


def shift_key_numbers(
    key_map: dict[str, dict[str, Any]], offset: int
) -> dict[str, dict[str, Any]]:
    """Rebuild the num:<n> lookup keys after a 51-based paper is renumbered."""
    if not offset:
        return key_map
    shifted: dict[str, dict[str, Any]] = {}
    for entry in key_map.values():
        number = entry.get("questionNumber")
        if isinstance(number, int) and number >= 50:
            entry["questionNumber"] = number - offset
        ext_id = entry.get("externalQuestionId")
        lookup = (
            f"id:{ext_id}" if ext_id else f"num:{entry.get('questionNumber')}"
        )
        shifted[lookup] = entry
    return shifted


def build_cycle_key(paper_slug: str) -> str:
    """Unique stable identity for one subject/cycle/shift paper.

    The paper slug already encodes subject + date + shift from the title.
    The previous subject-year-session-shift key omitted the date, so e.g.
    22 June Morning and 23 June Morning shared one cycleKey and the importer
    merged the second paper into the first paper's row.
    """
    return paper_slug


def default_gemini_rpd_per_key(model: str) -> int:
    """Conservative free-tier daily budgets read from AI Studio (Dec 2026):
    Flash-class ~20 requests/day/project, Flash-Lite ~500."""
    return 500 if "flash-lite" in model else 20


def default_gemini_rpm(model: str) -> float:
    return 15.0 if "flash-lite" in model else 5.0


def count_pdf_pages(pdf_path: Path) -> int | None:
    if fitz is None:
        return None
    try:
        with fitz.open(pdf_path) as doc:
            return len(doc)
    except Exception:
        return None


def window_starts(
    page_count: int, window_step: int, pages_per_window: int = 2
) -> list[tuple[int, int]]:
    """1-based inclusive page ranges, mirroring the extraction loop in main()."""
    starts: list[tuple[int, int]] = []
    idx = 0
    while idx < page_count:
        starts.append((idx + 1, min(idx + pages_per_window, page_count)))
        if idx + pages_per_window >= page_count:
            break
        idx += window_step
    return starts


def build_call_plan(
    *,
    page_count: int,
    window_step: int,
    pages_per_window: int = 2,
    windows_dir: Path,
    force: bool,
    answer_key_page_count: int | None,
    answer_key_text_ok: bool,
    expected_questions: int,
    with_explanations: bool,
    explain_batch_size: int,
    explainer: str,
    gemini_key_count: int,
    groq_key_count: int,
    gemini_rpd_per_key: int,
    groq_rpd_per_key: int,
) -> dict[str, Any]:
    """Count NEW API calls this run (cache-aware) against free-tier budgets.

    Quotas bind per Google project / Groq organization, so both numbers are
    reported: `*_budget_pooled` assumes every key is its own project/org (the
    intended setup in src/lib/ai-keys.ts), `*_rpd_per_key` is the worst case
    where all keys share one project/org.
    """
    windows = window_starts(page_count, window_step, pages_per_window)
    vision_cached = (
        0
        if force
        else sum(
            1
            for start, end in windows
            if (windows_dir / f"win_{start:03d}_{end:03d}.json").exists()
        )
    )
    vision_new = len(windows) - vision_cached

    key_calls = 0
    key_source = "none"
    if answer_key_page_count is not None:
        if answer_key_text_ok:
            key_source = "pdf text layer (0 calls)"
        elif not force and (windows_dir / "key_text.json").exists():
            key_source = "cached text parse (0 calls)"
        else:
            key_cached = (
                0
                if force
                else sum(
                    1
                    for page_idx in range(1, answer_key_page_count + 1)
                    if (windows_dir / f"key_{page_idx:03d}.json").exists()
                )
            )
            key_calls = answer_key_page_count - key_cached
            key_source = "gemini vision"

    explain_total = (
        (expected_questions + explain_batch_size - 1) // explain_batch_size
        if with_explanations
        else 0
    )
    explain_cached = (
        0
        if force
        else sum(
            1
            for batch_idx in range(1, explain_total + 1)
            if explain_cache_path(windows_dir, explain_batch_size, batch_idx).exists()
        )
    )
    explain_new = explain_total - explain_cached

    provider = explainer
    if provider == "auto":
        provider = "groq" if groq_key_count else "gemini"

    gemini_new = vision_new + key_calls + (explain_new if provider == "gemini" else 0)
    groq_new = explain_new if provider == "groq" else 0
    return {
        "vision_windows_total": len(windows),
        "vision_cached": vision_cached,
        "vision_new_calls": vision_new,
        "answer_key_pages": answer_key_page_count or 0,
        "answer_key_source": key_source,
        "answer_key_new_calls": key_calls,
        "explain_batches_total": explain_total,
        "explain_cached": explain_cached,
        "explain_new_calls": explain_new,
        "explainer_provider": provider,
        "gemini_new_calls": gemini_new,
        "groq_new_calls": groq_new,
        "gemini_rpd_per_key": gemini_rpd_per_key,
        "groq_rpd_per_key": groq_rpd_per_key,
        "gemini_budget_pooled": gemini_rpd_per_key * max(gemini_key_count, 1),
        "groq_budget_pooled": groq_rpd_per_key * max(groq_key_count, 1),
        "over_gemini_budget": gemini_new > gemini_rpd_per_key * max(gemini_key_count, 1),
        "over_groq_budget": groq_new > groq_rpd_per_key * max(groq_key_count, 1),
        "warn_gemini_shared_project": gemini_new > gemini_rpd_per_key,
        "warn_groq_shared_org": groq_new > groq_rpd_per_key,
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
    parser.add_argument("--model", default="gemini-3.5-flash", help="Gemini model for Vision (and optional explanations). Free-tier RPD is ~20/project for Flash-class, ~500 for Flash-Lite.")
    parser.add_argument("--groq-model", default="openai/gpt-oss-20b", help="Groq text model for Stage 2 explanations (llama-3.3-70b-versatile was retired by Groq in Aug 2026)")
    parser.add_argument("--explainer", choices=["auto", "groq", "gemini"], default="auto")
    parser.add_argument("--explain-batch-size", type=int, default=8)
    parser.add_argument("--dpi", type=int, default=250)
    parser.add_argument("--window-step", type=int, choices=[1, 2], default=1, help="1=overlapping windows, 2=non-overlapping")
    parser.add_argument("--pages-per-window", type=int, choices=[1, 2], default=2, help="Images per vision call (default 2 = current scenario). Use 1 when Gemini sheds multi-image requests with 503 UNAVAILABLE under high demand; single-page windows cannot merge stems spanning a page break, so the completeness gate matters more.")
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
    parser.add_argument("--plan-only", action="store_true", help="Print the cache-aware API call budget and exit without any API calls")
    parser.add_argument("--gemini-rpd-per-key", type=int, default=None, help="Assumed Gemini free daily budget per project (default: 500 for flash-lite models, else 20)")
    parser.add_argument("--groq-rpd-per-key", type=int, default=100, help="Assumed Groq free daily budget per organization (default: 100)")
    parser.add_argument("--gemini-rpm", type=float, default=None, help="Assumed Gemini requests/minute per project for pacing (default: 15 for flash-lite, else 5)")
    parser.add_argument("--groq-rpm", type=float, default=10.0, help="Assumed Groq requests/minute per organization for pacing (default: 10)")
    parser.add_argument("--allow-over-budget", action="store_true", help="Proceed even when planned new calls exceed the assumed pooled daily budgets")
    args = parser.parse_args()
    if args.window_step > args.pages_per_window:
        parser.error("--window-step cannot exceed --pages-per-window (pages would be skipped)")

    gemini_keys = ApiKeyPool("GEMINI_API_KEY")
    groq_keys = ApiKeyPool("GROQ_API_KEY")
    if not gemini_keys:
        print(
            "Error: GEMINI_API_KEY_1.._20 is not set. The primary GEMINI_API_KEY "
            "is reserved for the deployed app and is never used by scripts.",
            file=sys.stderr,
        )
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

    # Budget preflight: count NEW calls against free-tier daily budgets before
    # spending any quota. Quotas bind per project/org, not per key, so the
    # pooled budget assumes each key is its own project (src/lib/ai-keys.ts).
    gemini_rpd_per_key = args.gemini_rpd_per_key or default_gemini_rpd_per_key(args.model)
    gemini_rpm = args.gemini_rpm or default_gemini_rpm(args.model)
    gemini_keys.configure_pacing(gemini_rpm)
    groq_keys.configure_pacing(args.groq_rpm)
    key_page_count = count_pdf_pages(args.answer_key_pdf) if args.answer_key_pdf else None
    key_text_ok = bool(args.answer_key_pdf) and (
        try_parse_answer_key_text(args.answer_key_pdf, args.expected_questions) is not None
        or ((windows_dir / "key_text.json").exists() and not args.force)
    )
    plan = build_call_plan(
        page_count=len(page_paths),
        window_step=args.window_step,
        pages_per_window=args.pages_per_window,
        windows_dir=windows_dir,
        force=args.force,
        answer_key_page_count=key_page_count,
        answer_key_text_ok=key_text_ok,
        expected_questions=args.expected_questions,
        with_explanations=args.with_explanations,
        explain_batch_size=args.explain_batch_size,
        explainer=args.explainer,
        gemini_key_count=len(gemini_keys.keys),
        groq_key_count=len(groq_keys.keys),
        gemini_rpd_per_key=gemini_rpd_per_key,
        groq_rpd_per_key=args.groq_rpd_per_key,
    )
    print(
        "Call budget: "
        f"vision {plan['vision_new_calls']} new/{plan['vision_windows_total']} windows "
        f"({plan['vision_cached']} cached), "
        f"answer key {plan['answer_key_new_calls']} calls via {plan['answer_key_source']}, "
        f"explanations {plan['explain_new_calls']} new/{plan['explain_batches_total']} batches "
        f"via {plan['explainer_provider']}."
    )
    print(
        f"New calls this run: Gemini {plan['gemini_new_calls']} "
        f"(assumed budget {plan['gemini_budget_pooled']}/day pooled across "
        f"{len(gemini_keys.keys)} keys; {gemini_rpd_per_key}/day if keys share one project), "
        f"Groq {plan['groq_new_calls']} "
        f"(assumed budget {plan['groq_budget_pooled']}/day pooled across "
        f"{len(groq_keys.keys)} keys; {args.groq_rpd_per_key}/day if keys share one organization)."
    )
    if args.plan_only:
        print("Plan only: no API calls made.")
        return 0
    if (plan["over_gemini_budget"] or plan["over_groq_budget"]) and not args.allow_over_budget:
        print(
            "ERROR: planned new calls exceed the assumed pooled daily budgets "
            f"(Gemini {plan['gemini_new_calls']}/{plan['gemini_budget_pooled']}, "
            f"Groq {plan['groq_new_calls']}/{plan['groq_budget_pooled']}). "
            "Use a Flash-Lite model, add project/org keys, split the run across "
            "days (cached windows resume free), or pass --allow-over-budget.",
            file=sys.stderr,
        )
        return 2
    if plan["warn_gemini_shared_project"]:
        print(
            f"WARNING: {plan['gemini_new_calls']} Gemini calls exceed a single project's "
            f"assumed {gemini_rpd_per_key}/day budget; this only fits if the "
            f"{len(gemini_keys.keys)} keys are separate projects.",
            file=sys.stderr,
        )
    if plan["warn_groq_shared_org"]:
        print(
            f"WARNING: {plan['groq_new_calls']} Groq calls exceed a single organization's "
            f"assumed {args.groq_rpd_per_key}/day budget; this only fits if the "
            f"{len(groq_keys.keys)} keys are separate organizations.",
            file=sys.stderr,
        )

    windows: list[dict[str, Any]] = []
    used_window_files: set[str] = set()
    idx = 0
    while idx < len(page_paths):
        batch = page_paths[idx : idx + args.pages_per_window]
        page_nums = [idx + 1 + offset for offset in range(len(batch))]
        cache_path = windows_dir / f"win_{page_nums[0]:03d}_{page_nums[-1]:03d}.json"
        used_window_files.add(cache_path.name)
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
            if args.delay > 0 and idx + args.pages_per_window < len(page_paths):
                time.sleep(args.delay)

        windows.append(window_data)
        if idx + args.pages_per_window >= len(page_paths):
            break
        idx += args.window_step

    # Hybrid resume: window caches from an earlier run under another scheme
    # (e.g. 2-page windows before a --pages-per-window 1 fallback) are still
    # valid extractions of this paper. Merge dedupes by question number and
    # keeps the most complete copy, so including them costs no API calls and
    # preserves spanning questions the single-page pass may have split.
    if not args.force:
        for cached_path in sorted(windows_dir.glob("win_*.json")):
            if cached_path.name not in used_window_files:
                print(f"Including cached window {cached_path.name} in merge (0 calls)...")
                windows.append(json.loads(cached_path.read_text(encoding="utf-8")))

    groups, questions = merge_window_results(windows)

    flat_match_lists = match_lists_without_tables(questions)
    if flat_match_lists:
        print(
            f"WARNING: {len(flat_match_lists)} match-the-following question(s) "
            f"have no Markdown table; import-pyq.mjs will normalize them: "
            f"{flat_match_lists}",
            file=sys.stderr,
        )
    inline_assertions = assertion_reasons_without_breaks(questions)
    if inline_assertions:
        print(
            f"WARNING: {len(inline_assertions)} assertion/reason question(s) "
            f"have Assertion and Reason on one line; import-pyq.mjs will split "
            f"them: {inline_assertions}",
            file=sys.stderr,
        )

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

    number_offset = renumber_paper_two_offset(questions, args.expected_questions)
    if number_offset:
        print(f"Numbering started at 51: shifted questions down by {number_offset}.")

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
            key_pdf_path=args.answer_key_pdf,
            expected_questions=args.expected_questions,
        )
        key_map = shift_key_numbers(key_map, number_offset)
        for q in questions:
            ext_id = q.get("externalQuestionId")
            q_num = q.get("questionNumber")
            # The key may be numbered (1-100) while the booklet also carries
            # NTA Question IDs; look the ID up first, then the number.
            entry = (key_map.get(f"id:{ext_id}") if ext_id else None) or key_map.get(
                f"num:{q_num}"
            )
            if entry:
                q["correctOptionIds"] = entry.get("correctLabels", [])
                q["answerStatus"] = entry.get("answerStatus", "SINGLE")
            else:
                q["correctOptionIds"] = []
                q["answerStatus"] = "SINGLE"

    # Key letters (A-D) must match the option labels actually stored (1-4).
    remapped = normalize_answer_labels(questions)
    if remapped:
        print(f"Remapped {remapped} key letters to numeric option labels.")

    # Build canonical SEO slugs
    paper_slug = slugify(args.paper_title, max_len=48)
    cycle_key = build_cycle_key(paper_slug)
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
    print(f"Gemini calls by key: {gemini_keys.stats_by_index()}")
    if groq_keys:
        print(f"Groq calls by key: {groq_keys.stats_by_index()}")
    print(f"JSON: {json_path}")
    print(f"QA Preview: {review_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
