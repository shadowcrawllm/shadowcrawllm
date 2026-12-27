# Tool reference

ShadowCrawLLM offers five tools by default (`"tools": "split"`). All five run through the same engine: the VPN check,
the address checks (no private or local addresses, DNS pinned to the checked address), the prompt-injection guard and
the in-memory store apply to every one of them.

`shadowcrawllm tools --json` prints the exact JSON schemas your MCP client sees.

Values are read leniently: numbers and booleans may come as strings (`"5"`, `"true"`), lists as a JSON string or a
single string. Unknown parameters are ignored and named in a first line `note: ignored unknown parameter(s): ...`.

## read_page

Read one web page, PDF or DOCX. If a URL without a `.pdf`/`.docx` ending turns out to be a document, it is read as one.

| Parameter | Type | Meaning |
|---|---|---|
| `url` (required) | string | http(s) URL |
| `question` | string | What you want to know: returns the passages that answer it (paragraphs by default), each with its URL |
| `view` | `card` \| `outline` \| `full_text` | `card` (default): title, date, 3-8 key verbatim quotes, entities and numbers. `outline`: size, key sentence and section structure. `full_text`: the whole extracted text (long; only when really needed) |
| `extract` | object | JSON schema `{type:"object", properties:{...}}` (up to 30 fields): structured data, each value with its evidence, in the details |
| `token_budget` | integer | Size of the answer, 200-6000 tokens (default 1200) |
| `actions` | array | Up to 20 browser steps before reading: `{click: css}`, `{type: css, text}`, `{scroll: 1..20}`, `{wait: ms}`, `{waitFor: css}`, `{key: "Enter"}` (needs `--with-browser`) |
| `options.render` | `auto` \| `always` \| `never` | `auto` (default) renders JavaScript pages in the headless browser when the plain page is empty or a script shell |
| `options.screenshot` | boolean | PNG of the rendered page (path in the details; in memory-only mode it is deleted with the process' temp dir) |
| `options.language` | string | Language version, e.g. `de-DE` (Accept-Language and browser locale) |
| `options.mobile` | boolean | Request the mobile view |
| `options.session` | boolean | Keep the site's cookies for this host across calls (in memory) |
| `options.max_age` | integer | Seconds; a younger copy from memory is returned without a new request, `0` = always fetch |
| `options.save_data` | boolean | Data-saving mode: block trackers, no cookies, uniform browser profile (default on) |
| `options.raw` | boolean | Also return the full text in the details |
| `options.passage_level` | `paragraph` \| `sentence` \| `window` | Granularity of `question` passages |
| `options.passages` | integer | Number of passages (sentence/window, 1-10) |
| `options.passage_budget` | integer | Token budget of the passages (paragraph, 50-4000) |

## search_web

Search the web without an API key (DuckDuckGo HTML results, optionally [your own SearXNG](searxng.md)). By default it reads the best results and returns the
passages that answer the query.

| Parameter | Type | Meaning |
|---|---|---|
| `query` (required) | string | Question or search terms |
| `scope` | `fact` \| `standard` \| `research` | `fact`: one short fact (fewer sources). `standard` (default). `research`: comparisons and overviews (more sources, more text) |
| `results_only` | boolean | Only the result list (title, URL, snippet), no page is fetched |
| `max_results` | integer | Number of results |

## crawl_site

Read pages of one site (same origin) from a start URL.

| Parameter | Type | Meaning |
|---|---|---|
| `url` (required) | string | Start URL |
| `question` | string | Best passages across the site; the site stays available to `query_site` |
| `max_pages` | integer | Page limit (default 12; with a question default 50, up to 2,000) |
| `depth` | integer | Link depth from the start URL (0-20) |
| `include_paths` | string[] | Only paths containing one of these substrings |
| `exclude_paths` | string[] | Never fetch paths containing one of these |
| `urls_only` | boolean | Only list the site's URLs (sitemaps, robots.txt, start-page links), read nothing |
| `options.robots` | boolean | `true`: skip URLs robots.txt disallows (the default with `polite`), `false`: ignore robots.txt |
| `options.sitemap` | boolean | Use the sitemap as an extra URL source (default true) |
| `options.crawl_delay_ms` | integer | Pause between requests, 0-5000 ms |
| `options.concurrency` | integer | Parallel requests (capped by the per-host limit, 2 with `polite`) |
| `options.total_cap` | integer | Total token cap over all pages |
| `options.filter` | string | With `urls_only`: only URLs whose path contains these words |
| `options.render`, `language`, `session`, `max_age`, `save_data`, `passage_*` | | as in `read_page` |

## query_site

Ask a site you read with `crawl_site` again, without any new request. Sites stay in memory for this process
(about an hour after the last use).

| Parameter | Type | Meaning |
|---|---|---|
| `site` (required) | string | URL or host of the crawled site |
| `question` | string | Best passages across all captured pages |
| `topic` | string | Words; lists exactly all pages that contain all of them, with a count |
| `offset` | integer | Continue the page list from here |

Without `question` and `topic` it lists the captured pages.

## forget

| Parameter | Type | Meaning |
|---|---|---|
| `target` (required) | string | Page URL or 16-character id; `cookies:<host>` deletes a host's kept cookies; `site:<host>` or `site:all` deletes crawled sites |

## The single tool

With `"tools": "single"` (or `"both"`) there is one tool, `shadowcrawllm`, with every engine parameter (`url`,
`search`, `crawl`, `map`, `website`, `pdf`, `delete` and their options). It is meant for clients that prefer one tool
and for power users; `shadowcrawllm tools --json` shows its schema. On the command line it is reachable as
`shadowcrawllm call shadowcrawllm '<json>'` (or `shadowcrawllm map <url>`).

## Answers

Every answer is text for the model. The structured details below come with the CLI's `--json`, and over MCP (`structuredContent`)
only with `"structuredOutput": true`, because several clients drop the text when both are present. Page text comes in an
envelope that marks it as data ([privacy](privacy.md#prompt-injection)). When a request fails, `isError` is set and the
text says why and what to try instead (for example: search first when an address is unknown).

With that setting `tools/list` publishes their JSON Schema (`outputSchema`, version 1). Within a version fields are only added; a renamed or removed
field or another type raises the version and the package's major version. Do not reject unknown fields.

Long calls report progress (`notifications/progress`, addresses read so far) when the client sends a progress token, and
`notifications/cancelled` ends a call at once: open connections are closed and nothing more is requested.

The details are short and contain no local paths except a screenshot you asked for. A field that does not apply is left
out:

| Field | Meaning |
|---|---|
| `ok`, `reason`, `error_type`, `hint` | Success; on failure why, a stable code (`not_found`, `no_results`, `dns`, `network`, `little_text`, `suspected_injection`, `no_vpn_tunnel`, `cancelled`) and the next step |
| `view` | `card`, `outline`, `full_text`, `url_list`, `site`, `delete` |
| `url`, `status`, `title`, `pages` | Address, HTTP status, document title and page count (documents) |
| `tokens`, `quotes`, `over_budget`, `from_memory`, `change` | Size of the answer (estimate), number of quotes, budget exceeded, answered from memory, page `new` / `unchanged` / `changed` since the last read |
| `rendered`, `sandbox`, `render_error`, `actions`, `screenshot` | Browser: used, inside its sandbox, why it failed, result of each step, path of the PNG |
| `data`, `evidence` | `extract`: the values, and for each the source and the quote it came from |
| `raw_text` | With `options.raw` |
| `question` | `passages`, `pages`, `ranking` (`e5`, `bm25`, or `whole_page` when a short page is returned completely) |
| `query`, `results` | Search: the query and `url`, `title`, `snippet` per result |
| `failed_search_sources` | Search: sources that gave nothing usable (`source`, `reason`); only with `searxngUrl` or `checkSearchResults` |
| `crawl` | `start`, `pages`, `max_pages`, `depth`, `blocked_by_robots`, `crawl_delay_s`, `not_fetched`, `stopped_early`, `results` (per page `url`, `title`, `ok`, `reason`) |
| `urls` | `urls_only`: `url`, `last_modified`, `blocked_by_robots` |
| `site_index`, `available_sites` | What is kept in memory for `query_site` |
| `paywall`, `overlay_removed`, `ocr` | `partial` / `full`; an overlay hid the text; text recognized from scans |
| `replacement`, `archive_copy`, `route` | The text comes from another address than the requested one: which and why |
| `injection_guard` | `hidden_removed`, `instructions_marked` |
| `sources` | Per fetched address: `url`, `fetched_at`, `sha256` of the received bytes, `contact` (`website`, `search_engine`), `exit_country`, and `reliability` when `sourceReliability` is set |
