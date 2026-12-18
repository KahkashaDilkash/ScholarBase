#!/usr/bin/env python3
"""Print a one-line quality summary for an extracted PYQ file.

Usage: .venv/bin/python scripts/exam-prep/verify_extracted.py <extracted.json> [...]
Mirrors import-pyq.mjs isIndexableQuestion gates (valid unit, stem >= 20,
>= 2 options, correct-or-DROPPED, explanation >= 80 chars).
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

TAXONOMY = Path(__file__).with_name("syllabus_taxonomy.json")
MARKDOWN_TABLE_DIVIDER = re.compile(r"\|\s*:?-{3,}")
ASSERTION_REASON_INLINE = re.compile(
    r"Assertion\s*['\"‘’]?\(?A\)?['\"‘’]?\s*\**\s*:[^\n]*\bReasons?\s*['\"‘’]?\(?R\)?['\"‘’]?\s*\**\s*:",
    re.IGNORECASE,
)


def load_units() -> dict[str, set[str]]:
    tax = json.loads(TAXONOMY.read_text(encoding="utf-8"))
    return {
        s["slug"]: {u["code"] for u in s["units"]} for s in tax["subjects"]
    }


def main() -> int:
    units_by_slug = load_units()
    for raw_path in sys.argv[1:]:
        path = Path(raw_path)
        data = json.loads(path.read_text(encoding="utf-8"))
        questions = data["questions"]
        units = units_by_slug.get(data["paper"]["subjectSlug"], set())

        def indexable(q: dict) -> bool:
            return bool(
                q.get("unitCode") in units
                and q.get("stem")
                and len(q["stem"].strip()) >= 20
                and len(q.get("options", [])) >= 2
                and (q.get("answerStatus") == "DROPPED" or q.get("correctOptionIds"))
                and q.get("explanation")
                and len(q["explanation"].strip()) >= 80
            )

        ext = data["extraction"]
        missing_expl = [q["questionNumber"] for q in questions if not q.get("explanation")]
        short_expl = [
            q["questionNumber"]
            for q in questions
            if q.get("explanation") and len(q["explanation"].strip()) < 80
        ]
        dropped = [q["questionNumber"] for q in questions if q.get("answerStatus") == "DROPPED"]
        no_correct = [
            q["questionNumber"]
            for q in questions
            if not q.get("correctOptionIds") and q.get("answerStatus") != "DROPPED"
        ]
        bad_units = [
            q["questionNumber"] for q in questions if q.get("unitCode") not in units
        ]
        flat_match_lists = [
            q["questionNumber"]
            for q in questions
            if q.get("questionType") == "MATCH_THE_FOLLOWING"
            and not MARKDOWN_TABLE_DIVIDER.search(str(q.get("stem") or ""))
        ]
        inline_assertions = [
            q["questionNumber"]
            for q in questions
            if q.get("questionType") == "ASSERTION_REASON"
            and ASSERTION_REASON_INLINE.search(str(q.get("stem") or ""))
        ]
        print(
            f"SUMMARY {data['paper']['slug']} complete={ext['complete']} "
            f"extracted={ext['extracted']}/{ext['expected']} "
            f"indexable={sum(indexable(q) for q in questions)}/{len(questions)} "
            f"explained={len(questions) - len(missing_expl)}/{len(questions)} "
            f"missing_expl={missing_expl} short_expl={short_expl} "
            f"dropped={dropped} no_correct={no_correct} bad_units={bad_units} "
            f"flat_match_lists={flat_match_lists} "
            f"inline_assertion_reasons={inline_assertions} "
            f"groups={len(data['groups'])}"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
