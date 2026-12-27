# Blind set (200 public pages)

`cases.json` holds 200 public pages in nine categories (docs, shops, encyclopedias, news, government, PDFs and papers,
forums, JavaScript apps) with one question each. It was written on 2026-12-21 without running any compared tool on
these pages, and only liveness was checked (plain HTTP status; 404s replaced, blocked or slow sites kept on purpose).
`SHA256SUMS` freezes it. There are no reference answers: `judge.py` lets a model answer only from each tool's text and
compares the answers blind in both orders.

```sh
node bench/run-shadowcrawllm.mjs --arms question --cases bench/blind/cases.json --out bench/blind/results
python3 bench/run-others.py crawl4ai --cases bench/blind/cases.json --out bench/blind/results
python3 bench/run-others.py jina --allow-cloud --cases bench/blind/cases.json --out bench/blind/results
JUDGE_URL=http://127.0.0.1:8001/v1 JUDGE_MODEL=<model> python3 bench/blind/judge.py bench/blind/results
```

Rule: measure once, after tuning. A tool tuned against this set needs a new set for its next claim.
