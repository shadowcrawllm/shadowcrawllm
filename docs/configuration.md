# Configuration

The config file is `~/.config/shadowcrawllm/config.json` (or `$SHADOWCRAWLLM_CONFIG`). Every key is optional; a
missing file means the defaults. A broken file or an unknown value is an error, never a silent fallback.
`shadowcrawllm doctor` shows what is in effect.

```json
{
  "egress": "strict",
  "tools": "split",
  "englishOutput": true,
  "polite": false,
  "engine": {}
}
```

## Top level

| Key | Values (default first) | Meaning |
|---|---|---|
| `egress` | `strict`, `route`, `tailscale`, `off` | VPN check before every connection (a route answer is reused for 1 second). `strict`: a Tailscale exit node is online, **or** the kernel routes public IPv4 (and IPv6, if there is a route) through a VPN interface (WireGuard, OpenVPN, any TUN device, or one listed in `tunnelInterfaces`). `route` / `tailscale`: only that check. Every address contacted must be routed through the VPN as well. `off`: no check. See [privacy](privacy.md). Old names `auto` = `strict`, `none` = `off`. |
| `tunnelInterfaces` | `[]`, list of names | Further interfaces that are your VPN, e.g. `["ppp0"]` for an L2TP, SSTP or PPTP client or an IPsec (xfrm) interface. PPP and TAP interfaces and mobile modems are not recognized on their own, because they are often the normal internet connection. **Never list that one**: websites would see your real IP address while the check reports a tunnel. |
| `dnsCheck` | `require`, `warn` | `require`: no request while name lookups go to a nameserver outside the tunnel (it would see the names of the websites you read). `warn`: accept that; `doctor` still reports it. See [privacy](privacy.md#the-vpn-check). |
| `tools` | `split`, `single`, `both` | `split`: `read_page`, `search_web`, `crawl_site`, `query_site`, `forget`. `single`: one tool `shadowcrawllm` with every parameter. `both`: all six. |
| `englishOutput` | `true`, `false` | English labels, reasons and hints. `false` gives the engine's original German labels. Page text is always verbatim. |
| `structuredOutput` | `false`, `true` | `true` adds the structured details to MCP answers (`structuredContent` and `outputSchema`, see [tools](tools.md#answers)). Leave it off unless you know that your client passes the text on as well: Claude Code, for example, gives the model only the details when both are there, i.e. neither the page nor its envelope. The CLI has them with `--json`. |
| `polite` | `false`, `true` | `true` is the careful profile: `robots: "obey"`, `maxPerHost: 2`, `crawlRate: 2`, `crawlRateMax: 4`; `fallbacks`, `deadLinkRecovery`, `publicRoutes` and `crawlNachfragen` off. Values in `engine` win over it. |
| `engine` | object | Engine settings, below. |

Environment: `SHADOWCRAWLLM_HOME` (data directory, default `~/.local/share/shadowcrawllm`, mode 700),
`SHADOWCRAWLLM_CONFIG` (config file).

## Engine settings

English names below; the engine's original (German) names are accepted as well. Settings that the host owns
(agent lists, the VPN switch, the tool set) cannot be set here and are reported as ignored.

### Privacy and contact

| Setting | Default | Meaning |
|---|---|---|
| `memoryOnly` | `true` | Pages, cards, cookies and site indexes live in process memory (60 min after last use, 256 MB cap); nothing is written to the data directory. Screenshots, OCR files and the browser's temporary profile are short-lived files in a private directory under `/dev/shm`. `false`: a page store on disk (`storeMaxBytes`). |
| `saveData` | `true` | Block trackers, no cookies, a uniform browser profile (UTC, en-US, 1400x900), referer only within a site. |
| `fallbacks` | `true` | Extra contacts, all through the same VPN: the archive.org copy when a site blocks bots, a replacement page via search on 404/410, an equivalent public page when a page needs a login (marked as such, never bypassed), Bing when DuckDuckGo fails (often without usable results, see `checkSearchResults`). |
| `searxngUrl` | `""` | Your own [SearXNG](searxng.md) instance as a second search source. Loopback or private address only. |
| `searxngMode` | `fallback` | `fallback`: only when DuckDuckGo fails; `add`: both, merged by rank; `first`: SearXNG first. |
| `checkSearchResults` | `true` | Results from SearXNG and Bing must contain at least half of the query's words, otherwise the source counts as failed. Without cookies Bing often answers only the first word of a query. |
| `deadLinkRecovery` | `true` | On 404/410, a dead domain or a soft 404: try path variants, the moved page via its archived title, the archive copy, the sitemap and a checked search; marked as a replacement. |
| `crawlNachfragen` | `true` | A repeated crawl asks the site what changed (ETag, Last-Modified) instead of loading everything again. Kept in memory only; the site can recognize the repetition. (An English name follows.) |
| `accessFile` | `""` | Path of a JSON file with your own headers/cookies per host (`{"host": {"headers": {...}, "cookies": [{"name","value"}]}}`). Values never appear in answers, details or logs. |
| `storeMaxBytes` | 524288000 | Size cap of the on-disk store (only with `memoryOnly: false`). |

### Treating websites

| Setting | Default | Meaning |
|---|---|---|
| `robots` | `use` | For URL listing and crawls: `use` reads robots.txt, fetches disallowed URLs last and marks them; `obey` skips them; `ignore` does not read the file. Single pages do not read robots.txt. Crawl-delay is reported, not waited for. |
| `maxPerHost` | 6 | Parallel requests per host. |
| `crawlRate` | 8 | Large crawls (over 100 pages): start rate in requests per second per host (0 = no limit). |
| `crawlRateMax` | 96 | The rate rises only while the host's response time does not grow, up to this value, and falls back when it does. |

`Retry-After` and HTTP 429 are always respected.

### How requests look

| Setting | Default | Meaning |
|---|---|---|
| `userAgent` | `""` | Empty: a current generic desktop browser user agent (no product or version marker of this tool). A non-empty string is sent as is. |
| `profileCountry` | `""` | Country of the header profile (`DE`, `US`, ...); empty = from the VPN exit's name when it contains one, else `en-US`. |
| `browserProfile` | `{}` | Your own browser profile (`userAgent`, `language`, `timezone`, `width`, `height`, `dpr`). |
| `fonts` | common Linux fonts | Font families a rendered page can see (fontconfig): DejaVu, Liberation, Noto Color Emoji. `[]` = all fonts of this system, which can identify you; needed for screenshots of pages in other scripts. |
| `humanLike` | `false` | In browser `actions`: curved mouse paths, typing key by key, wheel scrolling. Four times slower, no measured gain. |
| `kopfOhneGeste` | `true` | Requests without the header that says a person clicked; some sites answer 403 to it. (An English name follows.) |
| `rotateExits` | `false` | Mullvad only: rotate between Mullvad's SOCKS5 relays inside the existing tunnel, one exit per call and fixed per host for 30 min. |
| `exitCountry` | `same` | With `rotateExits`: `same` = relays in the tunnel's country only, `any` = all relays. |

### Browser

| Setting | Default | Meaning |
|---|---|---|
| `browserSandbox` | `required` | `required`: pages are rendered only inside the browser's sandbox; without it they are not rendered. `off`: render without a sandbox. **A malicious page can then run code as your user**; the server warns at every start. See [the browser sandbox](privacy.md#the-browser-sandbox). |
| `browserControl` | `patchright` | Browser control library (installed by `--with-browser`); `playwright` only if you provide playwright-core yourself. |
| `browserBackend` | `shell` | `shell` = Chromium headless shell. `brave` = Brave headless from a verified local copy in the data directory, `brave/aktuell/app/brave` with its checksum list `brave/aktuell/app.SHA256SUMS` (advanced, not installed by the installer). |
| `webgl` | `software` | `software` = SwiftShader. `gpu` = the real GPU, only with the GPU name mask built with `core/gpu/bauen.sh` into `gpu/` in the data directory (advanced). |

### Blocked pages

When a site refuses a single page (HTTP 401/403, bot block or CAPTCHA page), ShadowCrawLLM looks for the same content where it is
offered openly (`publicRoutes`, `fallbacks`). Two further routes are off until you turn them on. None of them solves a CAPTCHA,
logs in or gets past a paywall, none runs after a rate limit (HTTP 429), and an answer that came this way says so (`route` in the
details). With `"polite": true` a refusal is the answer.

**Before you use them:** the site has said no to this request. Trying again another way can violate its terms of use and,
depending on where you live and what you read, the law. Whether you may do that is your decision and your
responsibility.

| Setting | Default | What it does | Who else sees the request |
|---|---|---|---|
| `retryOtherExits` | `0` | 1-6: repeats the request through up to that many other Mullvad relays in the same country (needs `rotateExits`). Not for hosts in `accessFile`. | nobody new; the site sees another VPN address |
| `publicRoutes` | `true` | Looks for the same content where it is offered openly: the site's feed, its public WordPress API, the Common Crawl archive, and for a few portals an equivalent public page (possibly on another portal). | Common Crawl, or the other portal |
| `redlib` | `false` | Reads blocked Reddit pages through a public Redlib instance, an alternative Reddit interface run by third parties. Content may be outdated or altered. | the Redlib instance; the instance list comes from raw.githubusercontent.com |
| `redlibInstances` | `[]` | Your own list of instances (`https://` origins); empty = three random ones from the official list. | |

### Reading and ranking

| Setting | Default | Meaning |
|---|---|---|
| `cardTokens` | 1200 | Token budget of an evidence card (200-6000). |
| `questionRanking` | `e5` | `e5` = semantic ranking with local models (`--with-semantic`: multilingual-e5-small, a reranker and a fast preselection for large sites), falling back to BM25 when they are missing (`ranking` in the details says which one was used). `bm25` = word ranking only. |
| `fullerAnswers` | `true` | A question about one page or PDF gets the opening of the page, passages in page order under their headings, price lines with plan names, and more room (about 1,200 tokens, 1,600 for explanations, 2,400 for PDFs: columns, tables and whole sections). JavaScript pages whose raw HTML is visibly unfinished are rendered, and content that loads late is waited for. `false` = shorter excerpts (about 800 tokens). |
| `extractor` | `trafilatura` | `trafilatura` (Python) or `rs` (rs-trafilatura, faster, slightly fewer good cards; falls back when missing; needs a Rust toolchain, `core/py/einrichten-rs.sh`). |
| `sourceReliability` | `{}` | Reliability grade A-F per host for the provenance details (subdomains inherit). |

## Examples

Crawling your own site, robots.txt not read, more parallel requests:

```json
{ "engine": { "robots": "ignore", "maxPerHost": 8 } }
```

The careful profile, but with archive copies and replacements:

```json
{ "polite": true, "engine": { "fallbacks": true } }
```

Mullvad users who want a different exit per site:

```json
{ "engine": { "rotateExits": true, "exitCountry": "same" } }
```

No VPN on purpose (for example inside a VPN container that you trust, or for testing). Websites see your IP:

```json
{ "egress": "off" }
```
