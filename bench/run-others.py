#!/usr/bin/env python3
"""Run other tools on the same benchmark cases (one result file per arm, same format as run-shadowcrawllm.mjs).

    python3 bench/run-others.py <arm> [--out bench/results] [--pause 3]

Arms (install what you want to compare; nothing here is installed by ShadowCrawLLM):
  plain          urllib GET + trafilatura full text (pip install trafilatura) - the "just fetch and extract" baseline
  crawl4ai       Crawl4AI, pruning filter (pip install crawl4ai && crawl4ai-setup)
  crawl4ai-bm25  Crawl4AI with its BM25 filter on the question
  crawl4ai-site  Crawl4AI BFS deep crawl of the site cases (depth 2, 25 pages)
  firecrawl      self-hosted Firecrawl /v2/scrape at $FIRECRAWL_URL (default http://127.0.0.1:3002)
  firecrawl-local       Firecrawl Local (cargo install firecrawl-local), started with FIRECRAWL_CLOUD=off firecrawl-local serve
  firecrawl-local-site  the same, crawl of the site cases (depth 2, 25 pages)
  jina           Jina Reader (r.jina.ai, a cloud service: your URLs go to a third party). Needs --allow-cloud.
--cases FILE uses another page set (for example bench/blind/cases.json). Run it behind the same VPN as ShadowCrawLLM if you
compare times.
"""
import asyncio, json, os, sys, time, urllib.request, urllib.error

HERE = os.path.dirname(os.path.abspath(__file__))
args = sys.argv[1:]
if not args or args[0].startswith("-"):
    sys.exit(__doc__)
arm = args[0]
def opt(k, d):
    return args[args.index("--" + k) + 1] if "--" + k in args else d
OUT = os.path.abspath(opt("out", os.path.join(HERE, "results")))
PAUSE = float(opt("pause", "3"))
os.makedirs(OUT, exist_ok=True)
pages = json.load(open(opt("cases", os.path.join(HERE, "cases", "pages.json")), encoding="utf-8"))
sites = json.load(open(os.path.join(HERE, "cases", "sites.json"), encoding="utf-8"))
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

def http(url, data=None, headers=None, timeout=90):
    req = urllib.request.Request(url, data=data, headers={"User-Agent": UA, **(headers or {})})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.status, r.read().decode("utf-8", "replace")

def plain(c):
    import trafilatura
    st, html = http(c["url"])
    text = trafilatura.extract(html, url=c["url"], include_tables=True, output_format="markdown") or ""
    return bool(text.strip()), text, f"http {st}"

def firecrawl(c):
    base = os.environ.get("FIRECRAWL_URL", "http://127.0.0.1:3002")
    body = json.dumps({"url": c["url"], "formats": ["markdown"], "onlyMainContent": True, "timeout": 60000}).encode()
    st, t = http(base + "/v2/scrape", body, {"content-type": "application/json"})
    d = json.loads(t)
    if not d.get("success"):
        return False, "", str(d.get("error"))[:120]
    md = d["data"].get("markdown") or ""
    sc = d["data"].get("metadata", {}).get("statusCode")
    return bool(md.strip()) and (sc is None or sc < 400), md, f"status {sc}"

def firecrawl_site(c):
    base = os.environ.get("FIRECRAWL_URL", "http://127.0.0.1:3002")
    body = json.dumps({"url": c["start"], "limit": 25, "maxDiscoveryDepth": 2, "scrapeOptions": {"formats": ["markdown"]}}).encode()
    job = json.loads(http(base + "/v2/crawl", body, {"content-type": "application/json"})[1])
    end = time.time() + 300
    while time.time() < end:
        s = json.loads(http(base + "/v2/crawl/" + job["id"])[1])
        if s["status"] != "scraping":
            pages_read = [p for p in s.get("data") or [] if (p.get("markdown") or "").strip() and (p.get("metadata", {}).get("statusCode") or 200) < 400]
            text = "\n\n".join(f"# {p['metadata'].get('sourceURL') or p['metadata'].get('url')}\n{p['markdown']}" for p in pages_read)
            return bool(text), text, f"{s['status']}, {len(pages_read)} pages"
        time.sleep(0.2)
    return False, "", "time limit"

def jina(c):
    try:
        st, t = http("https://r.jina.ai/" + c["url"], headers={"Accept": "text/plain", "X-Return-Format": "markdown"})
        return bool(t.strip()), t, f"http {st}"
    except urllib.error.HTTPError as e:
        return False, "", f"http {e.code}"

async def crawl4ai_pages(bm25):
    from crawl4ai import AsyncWebCrawler, BrowserConfig, CrawlerRunConfig, CacheMode
    from crawl4ai.content_filter_strategy import BM25ContentFilter, PruningContentFilter
    from crawl4ai.markdown_generation_strategy import DefaultMarkdownGenerator
    rows = []
    async with AsyncWebCrawler(config=BrowserConfig(headless=True, verbose=False)) as cr:
        for c in pages:
            filt = BM25ContentFilter(user_query=c["question"]) if bm25 else PruningContentFilter()
            t0 = time.time()
            try:
                r = await cr.arun(c["url"], config=CrawlerRunConfig(cache_mode=CacheMode.BYPASS, page_timeout=60000, verbose=False,
                                  markdown_generator=DefaultMarkdownGenerator(content_filter=filt)))
                md = (r.markdown.fit_markdown or "") if r.markdown else ""
                ok = bool(r.success and md.strip() and (r.status_code or 200) < 400)
                rows.append({"id": c["id"], "ok": ok, "ms": round((time.time() - t0) * 1000), "text": md, "reason": None if ok else f"status {r.status_code} {r.error_message or ''}"[:160]})
            except Exception as e:  # noqa: BLE001
                rows.append({"id": c["id"], "ok": False, "ms": round((time.time() - t0) * 1000), "text": "", "reason": str(e)[:160]})
            print(arm, c["id"], rows[-1]["ok"], rows[-1]["ms"], len(rows[-1]["text"]), flush=True)
            await asyncio.sleep(PAUSE)
    return rows

async def crawl4ai_sites():
    from crawl4ai import AsyncWebCrawler, BrowserConfig, CrawlerRunConfig, CacheMode
    from crawl4ai.deep_crawling import BFSDeepCrawlStrategy
    from crawl4ai.content_filter_strategy import PruningContentFilter
    from crawl4ai.markdown_generation_strategy import DefaultMarkdownGenerator
    rows = []
    async with AsyncWebCrawler(config=BrowserConfig(headless=True, verbose=False)) as cr:
        for c in sites:
            t0 = time.time()
            try:
                res = await cr.arun(c["start"], config=CrawlerRunConfig(cache_mode=CacheMode.BYPASS, verbose=False, page_timeout=60000,
                                    deep_crawl_strategy=BFSDeepCrawlStrategy(max_depth=2, max_pages=25, include_external=False),
                                    markdown_generator=DefaultMarkdownGenerator(content_filter=PruningContentFilter())))
                parts = [f"# {r.url}\n{(r.markdown.fit_markdown or '') if r.markdown else ''}" for r in res if r.success]
                text = "\n\n".join(parts)
                rows.append({"id": c["id"], "ok": bool(text.strip()), "ms": round((time.time() - t0) * 1000), "text": text, "pages": len(parts)})
            except Exception as e:  # noqa: BLE001
                rows.append({"id": c["id"], "ok": False, "ms": round((time.time() - t0) * 1000), "text": "", "reason": str(e)[:160]})
            print(arm, c["id"], rows[-1]["ok"], rows[-1]["ms"], len(rows[-1]["text"]), flush=True)
            await asyncio.sleep(PAUSE)
    return rows

if arm == "jina" and "--allow-cloud" not in args:
    sys.exit("jina sends every URL to a cloud service; pass --allow-cloud if that is fine for these public test URLs")
if arm in ("crawl4ai", "crawl4ai-bm25"):
    rows = asyncio.run(crawl4ai_pages(arm == "crawl4ai-bm25"))
elif arm == "crawl4ai-site":
    rows = asyncio.run(crawl4ai_sites())
elif arm in ("plain", "firecrawl", "firecrawl-local", "firecrawl-local-site", "jina"):
    fn = {"plain": plain, "firecrawl": firecrawl, "firecrawl-local": firecrawl, "firecrawl-local-site": firecrawl_site, "jina": jina}[arm]
    rows = []
    for c in sites if arm.endswith("-site") else pages:
        t0 = time.time()
        try:
            ok, text, why = fn(c)
        except Exception as e:  # noqa: BLE001
            ok, text, why = False, "", str(e)[:160]
        rows.append({"id": c["id"], "ok": ok, "ms": round((time.time() - t0) * 1000), "text": text, "reason": None if ok else why})
        print(arm, c["id"], ok, rows[-1]["ms"], len(text), why, flush=True)
        time.sleep(PAUSE)
else:
    sys.exit("unknown arm " + arm + "\n" + __doc__)
f = os.path.join(OUT, arm + ".json")
json.dump({"arm": arm, "at": time.strftime("%Y-%m-%dT%H:%M:%S%z"), "rows": rows}, open(f, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("wrote", f)
