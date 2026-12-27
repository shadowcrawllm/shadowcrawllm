# Benchmark scripts

Reproduce [docs/benchmarks.md](../docs/benchmarks.md) or compare ShadowCrawLLM with your own tool.

```sh
node bench/run-shadowcrawllm.mjs                    # arms card, question, site -> bench/results/*.json
pip install trafilatura && python3 bench/run-others.py plain
pip install crawl4ai && crawl4ai-setup
python3 bench/run-others.py crawl4ai
python3 bench/run-others.py crawl4ai-bm25
python3 bench/run-others.py crawl4ai-site
FIRECRAWL_URL=http://127.0.0.1:3002 python3 bench/run-others.py firecrawl     # self-hosted Firecrawl
FIRECRAWL_CLOUD=off firecrawl-local serve &         # cargo install firecrawl-local
python3 bench/run-others.py firecrawl-local
python3 bench/run-others.py firecrawl-local-site
python3 bench/run-others.py jina --allow-cloud      # sends the test URLs to r.jina.ai
python3 bench/score.py                              # Markdown table
```

- `cases/pages.json`: 30 public pages, a question and the reference facts (each with a verbatim snippet).
- `cases/sites.json`: 4 public documentation sites with a question and reference facts.
- Result files hold the text each tool returned, its time and status; `score.py` counts reference snippets found in
  the text (normalized for Unicode, whitespace and Markdown) and reports median tokens (characters / 4) and time.
- Run every arm behind the same VPN and on the same machine if you compare times. Pages change over time: the
  reference facts were checked on 2026-12-21.
- To add a tool: write a result file `{"arm": "...", "rows": [{"id", "ok", "ms", "text"}]}` into `bench/results/`.
