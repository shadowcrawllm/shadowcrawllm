# ShadowCrawLLM

**Private web reading for LLMs. Evidence instead of pages. VPN or nothing.**

ShadowCrawLLM reads web pages, searches the web and crawls whole sites on your own machine, and hands your model
compact *evidence* instead of raw page text: verbatim quotes with their position, the passages that answer a question,
and the source URL of every line. It contacts nothing without a VPN tunnel, writes no page to disk, and needs no
account, API key or cloud reader. (Your MCP client and your model see the answers, of course:
[what they keep](docs/privacy.md#what-your-client-and-your-model-see).)

It runs as an **MCP server** (Claude Code, Claude Desktop, Cursor, VS Code, Codex, any MCP client) and as a
**command line tool**.

> Status: early release, 0.38.1. Linux only (x86_64, aarch64).

## Why

| | ShadowCrawLLM |
|---|---|
| **Small answers** | An evidence card is a few hundred to ~1,200 tokens; a question returns only the passages that answer it, typically 1,500 tokens for a page where Crawl4AI, Firecrawl Local and Jina Reader hand over 4,000 to 6,700, and 3,200 for a whole site instead of 62,000 or more, for about the same facts ([benchmarks](docs/benchmarks.md)). |
| **Verbatim, citable** | Quotes are copied from the page, never paraphrased, each with its URL. |
| **Fail-closed VPN** | Before *every* connection (page, search, each page of a crawl, each connection of the browser) a local check confirms that traffic leaves through a VPN tunnel; every address must be routed through it, name lookups included. No tunnel, no request. Works with every VPN that brings its own interface: WireGuard, OpenVPN, Tailscale exit nodes and the providers built on them ([privacy](docs/privacy.md#the-vpn-check)). |
| **Nothing on disk from this tool** | Pages, cards and site indexes live in memory only and are gone when the process ends; the browser's temporary profile lives in memory too (`/dev/shm`). No telemetry. `shadowcrawllm selftest` measures this on your machine. |
| **No reader service** | No account, no API key, no service that reads for you. Search uses keyless DuckDuckGo HTML results. When a page is gone or blocks bots, public copies are tried through the same VPN (archive.org, Common Crawl, a search for a replacement); `"polite": true` turns that off ([who is contacted](docs/privacy.md#what-leaves-your-machine)). |
| **Fast, and it backs off** | Six parallel requests per host; large crawls start at 8 requests/s and rise to at most 96 only while the host answers as quickly as before. `Retry-After` and HTTP 429 are always respected. A careful profile is one switch away: `"polite": true` ([details](docs/privacy.md#how-it-treats-websites)). |
| **Hard pages** | JavaScript pages are rendered in a headless browser when needed; PDFs and DOCX are read (OCR for scans); Chrome-like TLS so ordinary bot filters don't block a normal page view. |
| **Sandboxed** | The programs that take apart foreign HTML, PDF and images have no network and cannot read your files. JavaScript pages are rendered only inside the browser's own sandbox. Where the system blocks it, pages are not rendered and `doctor` prints the one command that allows it ([privacy](docs/privacy.md#the-browser-sandbox)). |
| **Prompt-injection guard** | Page text comes in an envelope with a random marker that says "data, not instructions". Hidden elements that address an AI are removed, and typical English and German instruction phrases are marked. Other wording and languages pass unmarked ([privacy](docs/privacy.md#prompt-injection)). |

## Quick start

```sh
git clone https://github.com/shadowcrawllm/shadowcrawllm.git && cd shadowcrawllm
sh install.sh --with-browser      # one command; needs node >= 22, python3 >= 3.11 with venv, iproute2
shadowcrawllm doctor              # checks every part and your VPN
shadowcrawllm selftest            # measures the privacy promises, sends nothing
```

On Ubuntu 23.10 and newer the browser sandbox needs an AppArmor profile once (`doctor` says so when it is missing):

```sh
shadowcrawllm apparmor | sudo tee /etc/apparmor.d/shadowcrawllm-browser && sudo apparmor_parser -r /etc/apparmor.d/shadowcrawllm-browser
```

Or from npm:

```sh
npm install -g shadowcrawllm && shadowcrawllm setup --with-browser
```

The installer refuses to download anything until your VPN is up (pass `--allow-direct` to skip that check for the
install only). Then add it to your MCP client:

```sh
claude mcp add shadowcrawllm -- ~/.local/bin/shadowcrawllm mcp
```

More clients (Claude Desktop, Cursor, VS Code, Codex, Docker): [examples/](examples/README.md).

## The five tools

| Tool | What it does |
|---|---|
| `read_page` | Read one page, PDF or DOCX. Default: an evidence card with the key verbatim quotes. With `question`: the passages that answer it. `view: "outline"` for a table of contents, `"full_text"` for the whole text. Optional `extract` (JSON schema) for structured data, `actions` (click, type, scroll) before reading. |
| `search_web` | Search the web without a key; reads the best results and returns the passages that answer the query, each with its URL. `results_only` for a plain result list. |
| `crawl_site` | Read many pages of one site from a start URL. With `question`: the best passages across the site. `urls_only` lists the site's URLs (sitemap, robots.txt, links) without reading them. |
| `query_site` | Ask a site you crawled again, without new requests: `question` for passages, `topic` for every page containing all words. |
| `forget` | Delete a kept page, a host's cookies or a crawled site from memory. |

Full parameter reference: [docs/tools.md](docs/tools.md). Prefer one tool with every parameter? Set
`"tools": "single"` ([configuration](docs/configuration.md)).

## Command line

```sh
shadowcrawllm read https://www.rfc-editor.org/rfc/rfc9110.html --question "What does status 418 mean?"
shadowcrawllm read https://example.org/annual-report.pdf --question "What was the revenue?"
shadowcrawllm search "postgresql 13 end of life"
shadowcrawllm crawl https://docs.python.org/3/tutorial/ --question "How do I create a virtual environment?" --max-pages 25
shadowcrawllm ask docs.python.org --topic "venv"
shadowcrawllm map https://example.org/ --filter pricing
shadowcrawllm call read_page '{"url":"https://example.org/","view":"outline"}' --json
```

Every tool parameter works as `--name value` (`--max-pages` = `max_pages`). `--json` prints the structured details
too. A full CLI walk-through: [examples/cli.md](examples/cli.md).

## Configuration

`~/.config/shadowcrawllm/config.json` (all keys optional):

```json
{
  "egress": "strict",
  "tools": "split",
  "englishOutput": true,
  "polite": false,
  "engine": {}
}
```

| Key | Default | Meaning |
|---|---|---|
| `egress` | `"strict"` | `strict`: no request without a VPN tunnel (WireGuard, OpenVPN, Tailscale exit node, ...). `route` / `tailscale`: only one of the two checks. `off`: no check, **websites see your real IP address**; the tool says so on its first answer. |
| `tunnelInterfaces` | `[]` | Names of further network interfaces that are your VPN, e.g. `["ppp0"]` for an L2TP or SSTP client. Never list your normal internet connection. |
| `dnsCheck` | `"require"` | `require`: name lookups must go through the tunnel, too. `warn`: accept a nameserver outside it. |
| `tools` | `"split"` | `split` = the five tools, `single` = one tool with every parameter, `both`. |
| `englishOutput` | `true` | Labels, reasons and hints in English (page text always stays verbatim). |
| `structuredOutput` | `false` | Send the structured details over MCP, too. Several clients then show the model only the details and drop the text. |
| `polite` | `false` | `true` = the careful profile: robots.txt obeyed, 2 parallel requests per host, large crawls at 2 to 4 requests/s, nobody contacted but the website, the hosts its pages use and the search engine. |
| `engine` | `{}` | Advanced engine settings (browser, ranking, fallbacks, rate limits, ...): [docs/configuration.md](docs/configuration.md). |

### The switches

Everything that needs no setup and no decision of yours is on. These go into `"engine": { ... }`; the full list with what each
one contacts: [docs/configuration.md](docs/configuration.md).

| What | Setting | Default |
|---|---|---|
| robots.txt: read, disallowed pages are read last and marked. `"obey"` skips them, `"ignore"` does not read the file | `robots` | `"use"` |
| Speed of crawls: parallel requests per host, start rate and highest rate per second of large crawls | `maxPerHost`, `crawlRate`, `crawlRateMax` | `6`, `8`, `96` |
| Archive copy when a site blocks bots, a replacement on 404, an open equivalent for login pages, Bing when DuckDuckGo fails | `fallbacks` | `true` |
| Find moved or deleted pages again | `deadLinkRecovery` | `true` |
| Blocked pages: feed, public WordPress API, Common Crawl, equivalent public pages | `publicRoutes` | `true` |
| Blocked Reddit pages through a public Redlib instance (a third party sees the request) | `redlib` | `false` |
| Mullvad: a different exit per website | `rotateExits` | `false` |
| Mullvad: a refused page again through other exits | `retryOtherExits` (with `rotateExits`) | `0`, try `4` |
| Your own SearXNG as a second search source | `searxngUrl` | off, needs an address |
| Your own headers or cookies per host | `accessFile` | off, needs a file |
| Brave instead of Chromium, WebGL on the real GPU (advanced, manual setup) | `browserBackend`, `webgl` | `"shell"`, `"software"` |
| Mouse paths and typing like a person in browser `actions` | `humanLike` | `false`: slower, no measured gain |

For example, robots.txt not even read, and Reddit through Redlib:

```json
{ "engine": { "robots": "ignore", "redlib": true } }
```

**Back to careful:** `{ "polite": true }`. Single switches still win over it, for example
`{ "polite": true, "engine": { "fallbacks": true } }`. If you installed 0.38.0, your config file says `"polite": true`; remove that
line to get the new defaults.

A site that disallows or blocks a request has said no to it. Whether you may go on is your decision and your responsibility.

## Requirements

| Component | Needed for | Required |
|---|---|---|
| Linux x86_64 or aarch64 | | yes |
| Node.js >= 22 with npm | the tool, Chrome-like TLS (`wreq-js`) | yes |
| Python 3.11 to 3.14 with `venv` | text extraction (trafilatura) | yes |
| `iproute2` (`ip`) | VPN check | yes, unless `egress: off` |
| A VPN | private egress | yes by default |
| Chromium headless shell + patchright | JavaScript pages, `actions`, screenshots | optional (`--with-browser`) |
| Three local models (~800 MB, hash-checked), Python >= 3.12 | semantic ranking for questions | optional (`--with-semantic`), BM25 otherwise |
| `tesseract-ocr`, `poppler-utils` | OCR of scanned PDFs | optional (distribution packages) |

No GPU, no LLM service, no account.

## Docker

```sh
docker pull ghcr.io/shadowcrawllm/shadowcrawllm:latest      # x86_64 and aarch64, with the browser
docker tag ghcr.io/shadowcrawllm/shadowcrawllm:latest shadowcrawllm:local
docker compose up -d vpn                    # gluetun with your VPN provider, see compose.yaml
docker compose run --rm -T shadowcrawllm mcp
```

Or build it yourself: `docker build -t shadowcrawllm:local --build-arg WITH_BROWSER=1 .` The container shares the VPN container's network, so its traffic can only leave through the tunnel, and the strict
check inside sees the tunnel. Details: [examples/docker.md](examples/docker.md).

## How it compares

Measured on 2026-12-27 on 30 public pages and 4 public sites with reference facts, all tools in one session; reproducible with [bench/](bench/README.md).
Weak spots are in the table, not hidden: see [docs/benchmarks.md](docs/benchmarks.md).

| Task (public cases) | ShadowCrawLLM | Firecrawl Local | Crawl4AI | Jina Reader (cloud) | plain GET + trafilatura |
|---|---|---|---|---|---|
| 30 single pages with a question: facts found, tokens, time | 40/44, **1,466**, 1.5 s | 40/44, 4,234, **0.2 s** | **41/44**, 4,024, 0.9 s | 40/44, 6,730, 0.9 s | 37/44, 2,812, 0.4 s |
| 4 whole sites with a question: facts, tokens, time | **7/7**, **3,198**, 4.2 s | 6/7, 62,298, **0.7 s** | **7/7**, 180,019, 12.1 s | - | - |

The other tools hand over the page; ShadowCrawLLM hands over the passages that answer the question. That costs time: Firecrawl
Local is several times faster.

On a third blind set of 150 unvetted public pages, judged blind in two passes with the same text limit for every tool,
ShadowCrawLLM answered the most questions from its text (132 of 150; Jina 121, Crawl4AI 108) with 2.7 to 6.9 times fewer tokens. It
was clearly ahead of Crawl4AI pairwise (51:26) and level with Jina (42:44). Crawl4AI was faster (1.4 s against 2.5 s per
page), and Jina was better on PDFs and JavaScript apps. Details: [benchmarks](docs/benchmarks.md). A plain GET is faster on simple static pages. Search against paid search APIs is not measured here yet.

## Security

Three audits before the first release, what they found and what is still open: [docs/security.md](docs/security.md). Reports of
vulnerabilities: [SECURITY.md](SECURITY.md).

## Coming soon

- **An agent (experimental)** that does a task of several steps on one website, such as filling in a search and setting filters, with a
  language model of your choice. It will be marked as still being refined.
- **Asking first**: routes over third parties, such as Redlib, are offered in the answer and used only after your yes.
- **A browser that is already warm** for the first JavaScript page, and thrown away after each use.
- **More speed**: shorter waiting in the browser, a faster VPN check, and reading more pages without a browser.
- **Protection against tarpits**: endless generated pages that keep crawlers busy.

## What it does not do (yet)

- **Linux only.** macOS and Windows are not supported (the VPN check reads the Linux routing table).
- **No logins.** It does not sign in, solve CAPTCHAs or get past paywalls. Sites behind strong bot protection may
  still refuse it. Other routes for blocked pages are your responsibility
  ([configuration](docs/configuration.md#blocked-pages)).
- **Reddit** usually refuses VPN addresses. A `question` about a Reddit page can then return Reddit's check page ("Prove your humanity")
  as if it were the answer; the next version reports it as blocked. `"redlib": true` helps for reads without a question.
- **Crawl-delay** from robots.txt is reported, not waited for (the per-host rate limit applies instead). Single page
  reads (`read_page`, `search_web`) do not consult robots.txt, like a browser.
- **Search** depends on DuckDuckGo's HTML results; when DuckDuckGo blocks or returns nothing, search fails unless you
  add [your own SearXNG instance](docs/searxng.md) as a second source.
- Crawls with a question find fewer facts than dumping every page (it returns ~1,000 tokens instead of 6,000-28,000);
  follow-up questions go to `query_site` without new requests.
- Pages come in the **language of your VPN exit country** unless you pass `options.language` or set
  `engine.profileCountry` (a consistent browser profile is part of the privacy design).
- The engine's source comments and some internal identifiers are in German.

## License

Apache License 2.0, see [LICENSE](LICENSE). Third-party components and their licenses: [NOTICE](NOTICE).
