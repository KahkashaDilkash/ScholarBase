#!/usr/bin/env bash
cd /home/aaquibdilkash/Documents/ScholarBase
# No --force: cached windows/*.json are reused, so a resumed run only pays for
# missing windows. --explain-batch-size 5 keeps each Groq JSON reply well
# inside the free per-minute token budget of the gpt-oss models.
# Model is Flash-Lite: Flash-class free quota is ~20/day/project and was
# exhausted/hanging on these keys (Dec 2026), Flash-Lite allows ~500/day.
# If Gemini sheds 2-image requests with 503 UNAVAILABLE under high demand,
# add --pages-per-window 1; cached 2-page windows still merge in for free.
# Add --plan-only to print the call budget without spending any quota.
nohup .venv/bin/python scripts/exam-prep/extract_pyq.py \
  --pdf data/papers/00/2026/UGC_NET_Paper_1_22_June_Evening_Questions.pdf \
  --answer-key-pdf data/papers/00/2026/UGC_NET_Paper_1_22_June_Evening_Answer_Key.pdf \
  --subject ugc-net-paper-1 \
  --paper-title "UGC-NET Paper 1 22 June Evening" \
  --year 2026 --session "June 2026" --shift Evening \
  --model gemini-3.5-flash-lite \
  --with-explanations \
  --explain-batch-size 5 \
  --expected-questions 50 \
  --out-dir data/papers/00/2026/out-22-june-evening \
  > /tmp/extract.log 2>&1 &
echo "STARTED PID: $!"
