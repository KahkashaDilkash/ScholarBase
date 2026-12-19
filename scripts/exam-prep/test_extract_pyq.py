#!/usr/bin/env python3
"""Unit tests for extract_pyq.py rate-limit handling and answer-key parsing.

Run with the project venv (has requests/Pillow/PyMuPDF):
  .venv/bin/python -m unittest scripts/exam-prep/test_extract_pyq.py
No network or API keys are used.
"""

from __future__ import annotations

import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))

import extract_pyq as ex

GEMINI_DAY_429_BODY = (
    '{"error": {"code": 429, "message": "Quota exceeded", "status": '
    '"RESOURCE_EXHAUSTED", "details": ['
    '{"@type": "type.googleapis.com/google.rpc.QuotaFailure", "violations": ['
    '{"quotaMetric": "generativelanguage.googleapis.com/'
    'generate_content_free_tier_requests_per_day_per_model_per_project", '
    '"quotaDimensions": {"model": "gemini-3.5-flash"}}]}, '
    '{"@type": "type.googleapis.com/google.rpc.RetryInfo", '
    '"retryDelay": "37s"}]}}'
)

GROQ_MINUTE_429_BODY = (
    '{"error": {"message": "Rate limit reached for model ... on tokens per '
    'minute (TPM): Limit 8000, Used 7990, Requested 200. Please try again in '
    '3s.", "type": "tokens"}}'
)


def _pool_with_keys(**env: str) -> ex.ApiKeyPool:
    # Clear any GEMINI_API_KEY* from the developer's shell first, so the tests
    # assert on the keys they pass and nothing else.
    cleared = {name: "" for name in os.environ if name.startswith("GEMINI_API_KEY")}
    with mock.patch.dict(os.environ, {**cleared, **env}, clear=False):
        return ex.ApiKeyPool("GEMINI_API_KEY")


class QuotaClassificationTest(unittest.TestCase):
    def test_gemini_daily_quota_classified_as_day(self) -> None:
        self.assertEqual(ex.classify_quota_scope(GEMINI_DAY_429_BODY), "day")

    def test_groq_minute_quota_classified_as_minute(self) -> None:
        self.assertEqual(ex.classify_quota_scope(GROQ_MINUTE_429_BODY), "minute")

    def test_retry_after_from_gemini_retry_delay(self) -> None:
        self.assertEqual(ex.parse_retry_after_s({}, GEMINI_DAY_429_BODY), 37.0)

    def test_retry_after_from_groq_body_message(self) -> None:
        self.assertEqual(ex.parse_retry_after_s({}, GROQ_MINUTE_429_BODY), 3.0)

    def test_retry_after_header_wins(self) -> None:
        self.assertEqual(
            ex.parse_retry_after_s({"Retry-After": "9"}, GROQ_MINUTE_429_BODY), 9.0
        )


class PostWithRetry429Test(unittest.TestCase):
    def test_429_raises_immediately_without_same_key_retries(self) -> None:
        """Regression: old code retried a 429 six times on the same key
        (6+12+24+48+60s of sleeps) before key rotation ever saw the error."""
        fake_response = mock.Mock(status_code=429, text=GEMINI_DAY_429_BODY, headers={})
        with (
            mock.patch.object(ex.requests, "post", return_value=fake_response) as post,
            mock.patch.object(ex.time, "sleep", lambda _s: None),
        ):
            with self.assertRaises(ex.ProviderQuotaError) as ctx:
                ex.post_with_retry(
                    "https://example.invalid/x",
                    json_payload={},
                    provider="gemini",
                )
        self.assertEqual(post.call_count, 1)
        self.assertEqual(ctx.exception.scope, "day")
        self.assertEqual(ctx.exception.retry_after_s, 37.0)


class EmptyCompletionTest(unittest.TestCase):
    def test_gemini_missing_parts_raises_empty_completion(self) -> None:
        fake_response = mock.Mock(
            status_code=200,
            headers={},
        )
        fake_response.json.return_value = {
            "candidates": [{"content": {}}],
            "promptFeedback": {"blockReason": "SAFETY"},
        }
        with mock.patch.object(ex.requests, "post", return_value=fake_response):
            with self.assertRaises(ex.EmptyCompletionError):
                ex.call_gemini_json("k", "gemini-3.5-flash-lite", "prompt")

    def test_empty_completion_rotates_to_next_key(self) -> None:
        pool = _pool_with_keys(GEMINI_API_KEY_1="k0", GEMINI_API_KEY_2="k1")

        def op(key: str) -> dict:
            if key == "k0":
                raise ex.EmptyCompletionError("empty")
            return {"ok": key}

        with mock.patch.object(ex.time, "sleep", lambda _s: None):
            self.assertEqual(ex.call_with_key_rotation(pool, op), {"ok": "k1"})


class KeyRotationTest(unittest.TestCase):
    def test_primary_key_is_never_used_by_scripts(self) -> None:
        # GEMINI_API_KEY belongs to the deployed app (AiKeyScope "background" in
        # src/lib/ai-keys.ts); unattended scripts must not spend its quota.
        pool = _pool_with_keys(GEMINI_API_KEY="main", GEMINI_API_KEY_1="k1")
        self.assertEqual(pool.keys, ["k1"])

    def test_daily_quota_rotates_to_next_key(self) -> None:
        pool = _pool_with_keys(GEMINI_API_KEY_1="k0", GEMINI_API_KEY_2="k1")

        def op(key: str) -> dict:
            if key == "k0":
                raise ex.ProviderQuotaError("gemini", "day", scope="day")
            return {"ok": key}

        with mock.patch.object(ex.time, "sleep", lambda _s: None):
            result = ex.call_with_key_rotation(pool, op)
        self.assertEqual(result, {"ok": "k1"})
        self.assertEqual(pool.calls["k0"], 1)

    def test_all_keys_day_exhausted_fails_fast(self) -> None:
        pool = _pool_with_keys(GEMINI_API_KEY_1="k0", GEMINI_API_KEY_2="k1")

        def op(_key: str) -> dict:
            raise ex.ProviderQuotaError("gemini", "day", scope="day")

        with mock.patch.object(ex.time, "sleep", lambda _s: None):
            with self.assertRaises(ex.AllKeysExhaustedError):
                ex.call_with_key_rotation(pool, op)
        # One attempt per key, no same-key retry storm.
        self.assertEqual(pool.calls, {"k0": 1, "k1": 1})

    def test_minute_cooldown_waits_then_retries(self) -> None:
        pool = _pool_with_keys(GEMINI_API_KEY_1="only")
        attempts = {"n": 0}

        def op(key: str) -> dict:
            attempts["n"] += 1
            if attempts["n"] == 1:
                raise ex.ProviderQuotaError(
                    "gemini", "minute", scope="minute", retry_after_s=0.2
                )
            return {"ok": key}

        result = ex.call_with_key_rotation(pool, op)
        self.assertEqual(result, {"ok": "only"})
        self.assertEqual(attempts["n"], 2)

    def test_timeout_rotates_to_next_key(self) -> None:
        pool = _pool_with_keys(GEMINI_API_KEY_1="k0", GEMINI_API_KEY_2="k1")

        def op(key: str) -> dict:
            if key == "k0":
                raise ex.requests.exceptions.ReadTimeout("hang")
            return {"ok": key}

        with mock.patch.object(ex.time, "sleep", lambda _s: None):
            result = ex.call_with_key_rotation(pool, op)
        self.assertEqual(result, {"ok": "k1"})

    def test_malformed_json_rotates_to_next_key(self) -> None:
        pool = _pool_with_keys(GEMINI_API_KEY="k0", GEMINI_API_KEY_1="k1")

        def op(key: str) -> dict:
            if key == "k0":
                raise ex.json.JSONDecodeError("bad", "{", 0)
            return {"ok": key}

        with mock.patch.object(ex.time, "sleep", lambda _s: None):
            self.assertEqual(ex.call_with_key_rotation(pool, op), {"ok": "k1"})

    def test_groq_400_rotates_but_gemini_400_does_not(self) -> None:
        def make_error(url: str) -> Exception:
            response = ex.requests.Response()
            response.status_code = 400
            request = ex.requests.PreparedRequest()
            request.prepare("POST", url)
            response.request = request
            return ex.requests.exceptions.HTTPError("400", response=response)

        self.assertTrue(ex.is_rotation_worthy(make_error("https://api.groq.com/openai/v1/chat/completions")))
        self.assertFalse(
            ex.is_rotation_worthy(
                make_error("https://generativelanguage.googleapis.com/v1beta/models/x:generateContent")
            )
        )

    def test_non_quota_error_propagates_without_rotation(self) -> None:
        pool = _pool_with_keys(GEMINI_API_KEY_1="k0", GEMINI_API_KEY_2="k1")

        def op(_key: str) -> dict:
            raise ValueError("boom")

        with self.assertRaises(ValueError):
            ex.call_with_key_rotation(pool, op)
        self.assertEqual(pool.calls["k1"], 0)


class AnswerKeyTextParseTest(unittest.TestCase):
    def test_sequential_key_with_dropped_and_multiple(self) -> None:
        text = "\n".join(
            [
                "Question", "Answer",
                "1", "(3)",
                "2", "(1,3)",
                "3", "No valid option",
                "4", "No unique complete option",
                "5", "(2)",
                "6", "(4)",
            ]
        )
        entries = ex.parse_answer_key_text(text, expected_questions=6)
        self.assertIsNotNone(entries)
        assert entries is not None
        by_num = {e["questionNumber"]: e for e in entries}
        self.assertEqual(by_num[1]["correctLabels"], ["3"])
        self.assertEqual(by_num[2]["correctLabels"], ["1", "3"])
        self.assertEqual(by_num[2]["answerStatus"], "MULTIPLE")
        self.assertEqual(by_num[3], {
            "questionNumber": 3,
            "externalQuestionId": None,
            "correctLabels": [],
            "answerStatus": "DROPPED",
        })
        self.assertEqual(by_num[4]["answerStatus"], "DROPPED")
        self.assertEqual(by_num[6]["correctLabels"], ["4"])

    def test_nta_id_key(self) -> None:
        text = "\n".join(
            [
                "34212315762", "2",
                "34212315763", "D",
                "34212315764", "(1)",
            ]
        )
        entries = ex.parse_answer_key_text(text, expected_questions=3)
        self.assertIsNotNone(entries)
        assert entries is not None
        self.assertEqual(entries[0]["externalQuestionId"], "34212315762")
        self.assertIsNone(entries[0]["questionNumber"])
        self.assertEqual(entries[1]["answerStatus"], "DROPPED")
        self.assertEqual(entries[2]["correctLabels"], ["1"])

    def test_letter_option_key_with_drop(self) -> None:
        text = "\n".join(
            [
                "1", "D",
                "2", "B",
                "3", "DROP",
                "4", "A",
                "5", "Dropped",
                "6", "No complete option",
            ]
        )
        entries = ex.parse_answer_key_text(text, expected_questions=6)
        self.assertIsNotNone(entries)
        assert entries is not None
        by_num = {e["questionNumber"]: e for e in entries}
        self.assertEqual(by_num[1]["correctLabels"], ["4"])  # letter D = option 4 here
        self.assertEqual(by_num[2]["correctLabels"], ["2"])
        self.assertEqual(by_num[3]["answerStatus"], "DROPPED")
        self.assertEqual(by_num[4]["correctLabels"], ["1"])
        self.assertEqual(by_num[5]["answerStatus"], "DROPPED")
        self.assertEqual(by_num[6]["answerStatus"], "DROPPED")

    def test_count_mismatch_returns_none_for_vision_fallback(self) -> None:
        text = "1\n(3)\n2\n(2)\n"
        self.assertIsNone(ex.parse_answer_key_text(text, expected_questions=50))

    def test_garbage_returns_none(self) -> None:
        self.assertIsNone(ex.parse_answer_key_text("no key table here\n", None))

    def test_legacy_pipe_table_combination_legend(self) -> None:
        text = "\n".join(
            [
                "| QNO  ANS  | QNO  ANS  | QNO  ANS  | QNO  ANS |",
                "|   1   1   |  26   4   |  51       |  76     |",
                "|   2   I   |  27   2   |  52       |  77     |",
                "|   3   K   |  28   3   |  53       |  78     |",
                "|   4   9   |  29   4   |  54       |  79     |",
                "9=ALL,A=12,B=13,C=14,D=123,E=124,F=134,H=23,I=24,J=234,K=34",
            ]
        )
        entries = ex._parse_legacy_table_answer_key(text, expected_questions=4)
        self.assertIsNotNone(entries)
        assert entries is not None
        by_num = {e["questionNumber"]: e for e in entries}
        self.assertEqual(by_num[1]["correctLabels"], ["1"])
        self.assertEqual(by_num[2]["correctLabels"], ["2", "4"])
        self.assertEqual(by_num[2]["answerStatus"], "MULTIPLE")
        self.assertEqual(by_num[3]["correctLabels"], ["3", "4"])
        self.assertEqual(by_num[3]["answerStatus"], "MULTIPLE")
        self.assertEqual(by_num[4]["answerStatus"], "DROPPED")

    def test_legacy_table_letter_options_and_drop_marker(self) -> None:
        text = "\n".join(
            [
                "| QNO | KEY | QNO | KEY |",
                "|  1  |  A  |  3  |  X  |",
                "|  2  |  D  |  4  |  B  |",
                "X = MARKS AWARDED TO ALL APPEARED CANDIDATES",
            ]
        )
        entries = ex._parse_legacy_table_answer_key(text, expected_questions=4)
        self.assertIsNotNone(entries)
        assert entries is not None
        by_num = {e["questionNumber"]: e for e in entries}
        self.assertEqual(by_num[1]["correctLabels"], ["A"])
        self.assertEqual(by_num[2]["correctLabels"], ["D"])
        self.assertEqual(by_num[3]["answerStatus"], "DROPPED")
        self.assertEqual(by_num[4]["correctLabels"], ["B"])

    def test_legacy_two_cell_table_or_and_comma_cells(self) -> None:
        text = "\n".join(
            [
                "| QNO | KEY | QNO | KEY |",
                "|  1  |  A  |  3  | A or C |",
                "|  2  | A,B&D | 4 |  X  |",
                "X = MARKS AWARDED TO ALL APPEARED CANDIDATES",
            ]
        )
        entries = ex._parse_legacy_table_answer_key(text, expected_questions=4)
        self.assertIsNotNone(entries)
        assert entries is not None
        by_num = {e["questionNumber"]: e for e in entries}
        self.assertEqual(by_num[1]["correctLabels"], ["A"])
        self.assertEqual(by_num[2]["correctLabels"], ["A", "B", "D"])
        self.assertEqual(by_num[2]["answerStatus"], "MULTIPLE")
        self.assertEqual(by_num[3]["correctLabels"], ["A", "C"])
        self.assertEqual(by_num[3]["answerStatus"], "MULTIPLE")
        self.assertEqual(by_num[4]["answerStatus"], "DROPPED")
        self.assertEqual(by_num[4]["correctLabels"], [])

    def test_legacy_z_legend_maps_digit_combinations(self) -> None:
        text = "\n".join(
            [
                "| QNO | KEY | QNO | KEY |",
                "|  1  |  A  |  3  |   4   |",
                "|  2  |  Z  |  4  | A or C|",
                "Z=ALL OPTIONS ARE CORRECT/ 1=A,B/ 2=A & C OPTIONS ARE CORRECT/ "
                "3=A & D OPTIONS ARE CORRECT/ 4=B & C OPTIONS ARE CORRECT/ "
                "5=B & D OPTIONS ARE CORRECT/ 6=D & C OPTIONS ARE CORRECT/ "
                "7=A, C & D OPTIONS ARE CORRECT/ 8=A, B & C OPTIONS ARE CORRECT",
            ]
        )
        entries = ex._parse_legacy_table_answer_key(text, expected_questions=4)
        self.assertIsNotNone(entries)
        assert entries is not None
        by_num = {e["questionNumber"]: e for e in entries}
        self.assertEqual(by_num[1]["correctLabels"], ["A"])
        self.assertEqual(by_num[2]["correctLabels"], ["A", "B", "C", "D"])
        self.assertEqual(by_num[2]["answerStatus"], "MULTIPLE")
        self.assertEqual(by_num[3]["correctLabels"], ["B", "C"])
        self.assertEqual(by_num[3]["answerStatus"], "MULTIPLE")
        self.assertEqual(by_num[4]["correctLabels"], ["A", "C"])
        self.assertEqual(by_num[4]["answerStatus"], "MULTIPLE")

    def test_legacy_single_i_is_option_one(self) -> None:
        text = "\n".join(
            [
                "| QNO  ANS  | QNO  ANS  |",
                "|   1   I   |   3   2   |",
                "|   2   3   |   4   4   |",
            ]
        )
        entries = ex._parse_legacy_table_answer_key(text, expected_questions=4)
        self.assertIsNotNone(entries)
        assert entries is not None
        by_num = {e["questionNumber"]: e for e in entries}
        self.assertEqual(by_num[1]["correctLabels"], ["1"])
        self.assertEqual(by_num[1]["answerStatus"], "SINGLE")

    def test_legacy_table_z_all_and_combo_codes(self) -> None:
        text = "\n".join(
            [
                "| QNO  ANS  | QNO  ANS  |",
                "|   1   C   |   4   Z   |",
                "|   2   1   |   5   A   |",
                "|   3   4   |   6   B   |",
                "Z=ALL OPTIONS ARE CORRECT/ 1=A,B/ 2=A & C OPTIONS ARE CORRECT/ "
                "3=A & D OPTIONS ARE CORRECT/ 4=B & C OPTIONS ARE CORRECT/ "
                "5=B & D OPTIONS ARE CORRECT/ 6=D & C OPTIONS ARE CORRECT",
            ]
        )
        entries = ex._parse_legacy_table_answer_key(text, expected_questions=6)
        self.assertIsNotNone(entries)
        assert entries is not None
        by_num = {e["questionNumber"]: e for e in entries}
        self.assertEqual(by_num[1]["correctLabels"], ["C"])
        self.assertEqual(by_num[2]["correctLabels"], ["A", "B"])
        self.assertEqual(by_num[2]["answerStatus"], "MULTIPLE")
        self.assertEqual(by_num[3]["correctLabels"], ["B", "C"])
        self.assertEqual(by_num[3]["answerStatus"], "MULTIPLE")
        self.assertEqual(by_num[4]["correctLabels"], ["A", "B", "C", "D"])
        self.assertEqual(by_num[4]["answerStatus"], "MULTIPLE")
        self.assertEqual(by_num[5]["correctLabels"], ["A"])


class CycleKeyTest(unittest.TestCase):
    def test_cycle_key_unique_per_paper_date_and_shift(self) -> None:
        # Regression: subject-year-session-shift keys collided across dates
        # (22 vs 23 June Morning shared one cycleKey; importer merged papers).
        morning_22 = ex.build_cycle_key(ex.slugify("UGC-NET Paper 1 22 June Morning", max_len=48))
        morning_23 = ex.build_cycle_key(ex.slugify("UGC-NET Paper 1 23 June Morning", max_len=48))
        evening_22 = ex.build_cycle_key(ex.slugify("UGC-NET Paper 1 22 June Evening", max_len=48))
        self.assertNotEqual(morning_22, morning_23)
        self.assertNotEqual(morning_22, evening_22)
        self.assertEqual(morning_22, "ugc-net-paper-1-22-june-morning")


class HeaderMapMergeTest(unittest.TestCase):
    def test_prefers_window_starting_on_question_page_over_neighbour_stem(self) -> None:
        header_map = {"id-a": (51, 2), "id-b": (52, 4)}
        windows = [
            {
                "_pages": [1, 2],
                "groups": [],
                "questions": [
                    {"externalQuestionId": "id-a", "questionNumber": 51,
                     "stem": "Question A stem", "options": [1, 2, 3, 4]},
                ],
            },
            {
                "_pages": [3, 4],
                "groups": [],
                "questions": [
                    # Page 4 carries id-b's header, but the stem belongs to A.
                    {"externalQuestionId": "id-b", "questionNumber": 52,
                     "stem": "Question A stem", "options": [1, 2, 3, 4]},
                ],
            },
            {
                "_pages": [4, 5],
                "groups": [],
                "questions": [
                    {"externalQuestionId": "id-b", "questionNumber": 52,
                     "stem": "Question B stem", "options": [1, 2, 3, 4]},
                ],
            },
        ]
        _groups, questions = ex.merge_window_results(windows, header_map=header_map)
        by_number = {q["questionNumber"]: q["stem"] for q in questions}
        self.assertEqual(by_number, {51: "Question A stem", 52: "Question B stem"})

    def test_english_copy_beats_hindi_copy(self) -> None:
        header_map = {"id-a": (51, 2)}
        windows = [
            {
                "_pages": [1, 2],
                "groups": [],
                "questions": [
                    {"externalQuestionId": "id-a", "questionNumber": 51,
                     "stem": "शिक्षा का अर्थ", "options": [1, 2, 3, 4]},
                ],
            },
            {
                "_pages": [2, 3],
                "groups": [],
                "questions": [
                    {"externalQuestionId": "id-a", "questionNumber": 51,
                     "stem": "Meaning of education", "options": [1, 2]},
                ],
            },
        ]
        _groups, questions = ex.merge_window_results(windows, header_map=header_map)
        self.assertEqual([q["stem"] for q in questions], ["Meaning of education"])

    def test_idless_copy_of_claimed_number_dropped_and_fallback_kept(self) -> None:
        header_map = {"id-a": (51, 2), "id-b": (52, 4)}
        windows = [
            {
                "_pages": [1, 2],
                "groups": [],
                "questions": [
                    {"externalQuestionId": "id-a", "questionNumber": 51,
                     "stem": "Question A stem", "options": [1, 2, 3, 4]},
                    {"questionNumber": 51, "stem": "Question A stem (no id)",
                     "options": [1, 2, 3, 4]},
                    {"questionNumber": 52, "stem": "Question B without header",
                     "options": [1, 2, 3, 4]},
                ],
            },
        ]
        _groups, questions = ex.merge_window_results(windows, header_map=header_map)
        by_number = {q["questionNumber"]: q["stem"] for q in questions}
        self.assertEqual(by_number, {51: "Question A stem", 52: "Question B without header"})

    def test_extra_leading_header_numbers_trimmed_to_expected_block(self) -> None:
        header_map = {
            f"id-{n}": (n, n) for n in range(50, 151)
        }
        trimmed = ex.trim_header_map(header_map, 100)
        self.assertEqual(
            sorted(number for number, _ in trimmed.values()), list(range(51, 151))
        )
        # Nothing to trim when the map already matches the expected count.
        self.assertEqual(ex.trim_header_map(trimmed, 100), trimmed)


class MergeGroupsTest(unittest.TestCase):
    def test_identical_stimulus_groups_canonicalized_and_orphans_dropped(self) -> None:
        windows = [
            {
                "groups": [
                    {"groupKey": "group_46_48", "stimulusText": "PASSAGE"},
                    {"groupKey": "group_orphan", "stimulusText": "UNUSED"},
                ],
                "questions": [
                    {"questionNumber": 46, "groupKey": "group_46_48", "stem": "a" * 30, "options": [1, 2]},
                ],
            },
            {
                "groups": [
                    {"groupKey": "group_46_50", "stimulusText": "PASSAGE"},
                ],
                "questions": [
                    {"questionNumber": 50, "groupKey": "group_46_50", "stem": "b" * 30, "options": [1, 2]},
                    {"questionNumber": 49, "groupKey": "group_46_50", "stem": "c" * 30, "options": [1, 2]},
                ],
            },
        ]
        groups, questions = ex.merge_window_results(windows)
        # group_46_50 wins (2 references vs 1); orphan group dropped.
        self.assertEqual(list(groups.keys()), ["group_46_50"])
        by_num = {q["questionNumber"]: q for q in questions}
        self.assertEqual(by_num[46]["groupKey"], "group_46_50")
        self.assertEqual(by_num[50]["groupKey"], "group_46_50")

    def test_merge_prefers_four_options_over_longer_truncated_stem(self) -> None:
        windows = [
            {
                "groups": [],
                "questions": [
                    {
                        "questionNumber": 65,
                        "stem": "Formal curriculum focuses on the Cognitive domain : (with a longer suffix)",
                        "options": [{"label": "1"}, {"label": "2"}],
                    }
                ],
            },
            {
                "groups": [],
                "questions": [
                    {
                        "questionNumber": 65,
                        "stem": "Formal curriculum focuses on the Cognitive domain :",
                        "options": [{"label": "1"}, {"label": "2"}, {"label": "3"}, {"label": "4"}],
                    }
                ],
            },
        ]
        _, questions = ex.merge_window_results(windows)
        self.assertEqual(len(questions), 1)
        self.assertEqual(len(questions[0]["options"]), 4)


class MergeUnnumberedDuplicateTest(unittest.TestCase):
    def test_unnumbered_duplicate_of_numbered_question_dropped(self) -> None:
        windows = [
            {
                "groups": [],
                "questions": [
                    {"questionNumber": 7, "stem": "Which language is not in the list?", "options": [1, 2]},
                ],
            },
            {
                "groups": [],
                "questions": [
                    {"questionNumber": None, "stem": "Which language is not in the list?", "options": [1, 2]},
                ],
            },
        ]
        _groups, questions = ex.merge_window_results(windows)
        self.assertEqual([q["questionNumber"] for q in questions], [7])

    def test_distinct_unnumbered_question_kept(self) -> None:
        windows = [
            {
                "groups": [],
                "questions": [
                    {"questionNumber": 7, "stem": "Numbered question stem here", "options": [1, 2]},
                    {"questionNumber": None, "stem": "A different unnumbered stem", "options": [1, 2]},
                ],
            },
        ]
        _groups, questions = ex.merge_window_results(windows)
        self.assertEqual(len(questions), 2)


class ExplanationItemsTest(unittest.TestCase):
    def test_dict_shape(self) -> None:
        res = {"explanations": [{"key": "a", "explanation": "x"}]}
        self.assertEqual(ex.explanation_items(res), [{"key": "a", "explanation": "x"}])

    def test_bare_list_shape_from_groq(self) -> None:
        res = [{"key": "a", "explanation": "x"}, "junk", 42]
        self.assertEqual(ex.explanation_items(res), [{"key": "a", "explanation": "x"}])

    def test_other_shapes_yield_empty(self) -> None:
        self.assertEqual(ex.explanation_items("nope"), [])
        self.assertEqual(ex.explanation_items(None), [])
        self.assertEqual(ex.explanation_items({"other": []}), [])


class ExplanationPartialCacheTest(unittest.TestCase):
    def test_partial_cache_regenerates_only_missing_and_merges(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            windows = Path(tmp)
            cache = ex.explain_cache_path(windows, 2, 1)
            cache.write_text(
                json.dumps({"explanations": [{"key": "q1", "explanation": "old"}]}),
                encoding="utf-8",
            )
            questions = [{"slug": "q1"}, {"slug": "q2"}]
            prompted: list[list[str]] = []

            def fake_build(_subject, chunk, _groups):
                prompted.append([q["slug"] for q in chunk])
                return "prompt"

            def fake_call(_pool, _fn):
                return {"explanations": [{"key": "q2", "explanation": "new"}]}

            with (
                mock.patch.object(ex, "build_explanation_prompt", side_effect=fake_build),
                mock.patch.object(ex, "call_with_key_rotation", side_effect=fake_call),
            ):
                ex.generate_explanations(
                    subject={},
                    groups={},
                    questions=questions,
                    windows_dir=windows,
                    explainer="gemini",
                    gemini_keys=mock.Mock(),
                    gemini_model="m",
                    groq_keys=None,
                    groq_model="",
                    batch_size=2,
                    delay_seconds=0,
                    force=False,
                )

            # Only the question the cache lacked was sent to the model.
            self.assertEqual(prompted, [["q2"]])
            self.assertEqual(questions[0]["explanation"], "old")
            self.assertEqual(questions[1]["explanation"], "new")
            # The cache keeps both, so the next run is a no-op.
            cached = json.loads(cache.read_text(encoding="utf-8"))
            self.assertEqual(
                {i["key"]: i["explanation"] for i in ex.explanation_items(cached)},
                {"q1": "old", "q2": "new"},
            )


class CallPlanTest(unittest.TestCase):
    def test_plan_counts_only_uncached_calls(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            windows = Path(tmp)
            (windows / "win_001_002.json").write_text("{}", encoding="utf-8")
            (windows / ex.explain_cache_path(windows, 5, 1).name).write_text(
                "{}", encoding="utf-8"
            )
            plan = ex.build_call_plan(
                page_count=5,
                window_step=1,
                windows_dir=windows,
                force=False,
                answer_key_page_count=1,
                answer_key_text_ok=True,
                expected_questions=50,
                with_explanations=True,
                explain_batch_size=5,
                explainer="auto",
                gemini_key_count=11,
                groq_key_count=11,
                gemini_rpd_per_key=20,
                groq_rpd_per_key=100,
            )
        self.assertEqual(plan["vision_windows_total"], 4)
        self.assertEqual(plan["vision_new_calls"], 3)
        self.assertEqual(plan["answer_key_new_calls"], 0)
        self.assertEqual(plan["explain_batches_total"], 10)
        self.assertEqual(plan["explain_new_calls"], 9)
        self.assertEqual(plan["gemini_new_calls"], 3)
        self.assertEqual(plan["groq_new_calls"], 9)
        self.assertFalse(plan["over_gemini_budget"])
        self.assertFalse(plan["over_groq_budget"])

    def test_window_starts_single_page_mode(self) -> None:
        self.assertEqual(
            ex.window_starts(4, 1, pages_per_window=1),
            [(1, 1), (2, 2), (3, 3), (4, 4)],
        )
        self.assertEqual(
            ex.window_starts(4, 1),
            [(1, 2), (2, 3), (3, 4)],
        )

    def test_explain_cache_name_includes_batch_size(self) -> None:
        path = ex.explain_cache_path(Path("w"), 5, 3)
        self.assertEqual(path.name, "explain_b5_003.json")


class MatchListQualityTest(unittest.TestCase):
    def test_flags_only_match_questions_without_a_markdown_table(self) -> None:
        questions = [
            {
                "questionNumber": 1,
                "questionType": "MATCH_THE_FOLLOWING",
                "stem": "List I\nA. First\nList II\nI. One",
            },
            {
                "questionNumber": 2,
                "questionType": "MATCH_THE_FOLLOWING",
                "stem": "| List I | List II |\n| --- | --- |\n| A. First | I. One |",
            },
            {
                "questionNumber": 3,
                "questionType": "SINGLE_CHOICE",
                "stem": "No list here",
            },
        ]

        self.assertEqual(ex.match_lists_without_tables(questions), [1])

    def test_flags_assertion_reason_sharing_one_line(self) -> None:
        questions = [
            {
                "questionNumber": 1,
                "questionType": "ASSERTION_REASON",
                "stem": "Assertion (A): Left. Reason (R): Right.",
            },
            {
                "questionNumber": 2,
                "questionType": "ASSERTION_REASON",
                "stem": "Assertion (A): Left.\nReason (R): Right.",
            },
        ]

        self.assertEqual(ex.assertion_reasons_without_breaks(questions), [1])


class NormalizeAnswerLabelsTest(unittest.TestCase):
    def test_letter_key_maps_to_numeric_options(self) -> None:
        questions = [
            {
                "options": [{"label": "1"}, {"label": "2"}, {"label": "3"}, {"label": "4"}],
                "correctOptionIds": ["C"],
            }
        ]

        self.assertEqual(ex.normalize_answer_labels(questions), 1)
        self.assertEqual(questions[0]["correctOptionIds"], ["3"])

    def test_mixed_paper_relabels_letters_to_positions(self) -> None:
        questions = [
            {
                "options": [{"label": "1"}, {"label": "2"}, {"label": "3"}, {"label": "4"}],
                "correctOptionIds": ["2"],
            },
            {
                "options": [{"label": "A"}, {"label": "B"}, {"label": "C"}, {"label": "D"}],
                "correctOptionIds": ["D"],
            },
        ]

        ex.normalize_answer_labels(questions)

        self.assertEqual([o["label"] for o in questions[1]["options"]], ["1", "2", "3", "4"])
        self.assertEqual(questions[1]["correctOptionIds"], ["4"])

    def test_fully_letter_paper_keeps_letters(self) -> None:
        questions = [
            {
                "options": [{"label": "A"}, {"label": "B"}, {"label": "C"}, {"label": "D"}],
                "correctOptionIds": ["B"],
            }
        ]

        ex.normalize_answer_labels(questions)

        self.assertEqual(questions[0]["correctOptionIds"], ["B"])


if __name__ == "__main__":
    unittest.main()
