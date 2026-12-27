# Benchmarks

Two sources: a small **reproducible** run on public pages (scripts in [bench/](../bench/README.md)), and an earlier,
larger comparison on real usage that cannot be published because the queries were private. Both are reported with
their weak spots.

## Reproducible run (2026-12-27, version 0.37.1 with fuller answers)

Setup: 30 public pages with a question each and 4 public documentation sites with a question, 44 + 7 reference facts
written down before the first run (`bench/cases/`). One run per arm, one after the other in one session, linux/aarch64, all
traffic through the same VPN. ShadowCrawLLM with the defaults of that version (`polite`, memory-only, ranking models and browser installed);
each arm in a fresh process. Firecrawl Local 0.1.1 as a local server in a container with Chromium and `FIRECRAWL_CLOUD=off`;
Crawl4AI 0.9.6 with Playwright Chromium; Jina Reader is the public cloud reader (`r.jina.ai`, no account); "plain" is a single
GET plus trafilatura, i.e. what most simple fetch tools do.

Metric: how many reference facts appear **verbatim in the text the tool hands to the model** (not whether a model
then answers correctly), tokens as characters / 4 for every tool, wall time per call.

### Single pages (30 public pages)

| Arm | Answered | Facts in text | Tokens (median) | Time (median) |
|---|---|---|---|---|
| Crawl4AI (pruning filter) | 30/30 | **41/44** | 4,024 | 0.9 s |
| ShadowCrawLLM `read_page` + question | 29/30 | 40/44 | **1,466** | 1.5 s |
| Firecrawl Local | 29/30 | 40/44 | 4,234 | **0.2 s** |
| Jina Reader (cloud) | 30/30 | 40/44 | 6,730 | 0.9 s |
| plain GET + trafilatura | 29/30 | 37/44 | 2,812 | 0.4 s |
| ShadowCrawLLM `read_page` card (no question) | 29/30 | 19/44 | 389 | 0.6 s |
| Crawl4AI with BM25 filter on the question | 30/30 | 18/44 | 908 | 0.9 s |

### Whole sites with a question (4 public sites, depth 2, up to 25 pages)

| Arm | Answered | Facts in text | Tokens (median) | Time (median) |
|---|---|---|---|---|
| ShadowCrawLLM `crawl_site` + question | 4/4 | **7/7** | **3,198** | 4.2 s |
| Crawl4AI BFS deep crawl (pruning filter) | 4/4 | **7/7** | 180,019 | 12.1 s |
| Firecrawl Local crawl | 3/4 | 6/7 | 62,298 | **0.7 s** |

### Reading the numbers

- **About the same facts, far fewer tokens.** On single pages the four full tools are within one fact of each other;
  ShadowCrawLLM needs 2.9 times fewer tokens than Firecrawl Local, 2.7 times fewer than Crawl4AI and 4.6 times fewer than Jina.
  On whole sites it needs 19 and 56 times fewer. It missed four facts: one because www.debian.org reset the connection (about one
  in four attempts that evening, plain clients rarely), a remark in RFC 9110, the number of floors of the Burj Khalifa and the core
  type of the Raspberry Pi 5.
- **Speed is not its strength.** Firecrawl Local answers a page seven times faster and crawls six times faster; it does not
  rank passages, and ShadowCrawLLM ran with `polite`, the default of that version: two parallel requests per host. Firecrawl Local returned no page of one
  of the four sites and was refused by one of the 30 pages.
- With a question it beats Crawl4AI's own question filter (BM25) by 40 to 18 facts. The card without a question is a
  summary aid (title, date, key quotes) and is not meant to contain specific facts.
- **More tokens than before.** Version 0.36.0 needed 702 tokens per page (43 of 44 facts, 2026-12-21); since then answers are
  fuller by default, because blind judges preferred that (below). `"fullerAnswers": false` gives the shorter ones.
- **Limits of this run.** 34 cases, one run, substring matching (short snippets like "LTS" can also match elsewhere on
  the page), times over a VPN vary, bot protection decisions vary over time and by exit. The same comparison on 2026-12-22, before
  search, PDFs and the browser were reworked, gave 42 (ShadowCrawLLM), 43 (Firecrawl Local), 42 (Jina) and 41 (Crawl4AI) of 44, so
  differences of one or two facts mean nothing. Pages change; rerun before you trust old numbers.

## Third blind run on 150 new public pages (2026-12-22, with fuller answers)

After the second run its 71 lost pages were used to improve explanations, prices, JavaScript pages and PDFs
(`fullerAnswers`, on by default). Then a third frozen set (`bench/blind3/`, written before any tool ran on it) was
measured once with the same protocol: same 100,000-character cut for every tool (hit 20 Crawl4AI and 33 Jina texts, no
ShadowCrawLLM text), one judge answers from one anonymous text, separate judges rank the answers blind in two passes.

| | ShadowCrawLLM | Crawl4AI | Jina Reader |
|---|---|---|---|
| Pages fetched | 140/150 | 126/150 | **145/150** |
| Question answered from the text | **132/150** | 108/150 | 121/150 |
| Tokens handed to the model (median) | **1,691** | 4,623 | 11,585 |
| Time per page (median) | 2.5 s | **1.4 s** | 3.1 s |

| Pairwise (both passes agree) | wins : ties : losses for ShadowCrawLLM |
|---|---|
| ShadowCrawLLM vs Crawl4AI | 51 : 73 : 26 |
| ShadowCrawLLM vs Jina Reader | 42 : 64 : 44 |

- **Better than before:** clearly ahead of Crawl4AI, level with Jina (second run: 45 : 46 : 59). Shops and documentation
  are even with Jina (7 : 7 and 5 : 4).
- **Still behind Jina:** PDFs (1 : 5) and JavaScript apps (4 : 8).
- **The price:** about twice the tokens of the second run (1,691 instead of 753), still 2.7 times fewer than Crawl4AI and
  6.9 times fewer than Jina. Crawl4AI is faster on this set. On 46 of these pages the version without fuller answers took
  2.3 s and the new one 2.7 s, so most of the gap to the 1.5 s of the second run comes from the pages, not the change.
- **Limits.** One run. Jina counts a page as fetched when it returns any text, including error pages. Judges are language
  models; many searched the long texts with a script instead of reading every line, which can hurt long texts. The tools
  ran one after the other within about an hour.

## Second blind run on 150 new public pages (2026-12-22, after the fixes)

A new frozen set (`bench/blind2/`, written before any tool ran on it) after the first set had been used to find and fix
weak spots. Fairer judging than in the first run: every text was cut at the same 100,000 characters for all tools (hit
22 Crawl4AI and 34 Jina texts, no ShadowCrawLLM text), one judge answered each question from one anonymous text alone,
and separate judges ranked the three answers blind in two passes with different orders (a win counts only when both
passes agree). Crawl4AI and Jina were fetched about an hour before ShadowCrawLLM.

| | ShadowCrawLLM | Crawl4AI | Jina Reader |
|---|---|---|---|
| Pages fetched | 136/150 | 124/150 | **145/150** |
| Question answered from the text | **126/150** | 112/150 | 114/150 |
| Tokens handed to the model (median) | **753** | 3,641 | 9,657 |
| Time per page (median) | **1.5 s** | 1.6 s | 3.6 s |

| Pairwise (both passes agree) | wins : ties : losses for ShadowCrawLLM |
|---|---|
| ShadowCrawLLM vs Crawl4AI | 51 : 54 : 45 |
| ShadowCrawLLM vs Jina Reader | 45 : 46 : 59 |

ShadowCrawLLM answers the most questions and is slightly ahead of Crawl4AI, but behind Jina in the pairwise judgment:
when both answer, Jina's whole-page text often gives the more complete answer (JavaScript apps 5:12, documentation 8:12,
PDFs 1:4). Jina also fetches more pages (it runs in the cloud with its own addresses; ShadowCrawLLM only sends through
your VPN). Shops are even with both (7:7 and 8:8).

## Blind run on 200 public pages (2026-12-21, version 0.37.1)

The frozen blind set (`bench/blind/`, nine categories, written before any tool ran on it) against Crawl4AI 0.9.6 and Jina
Reader. Judges: fresh Claude subagents that saw only the question and the three texts, labelled A/B/C in a random order
per page, with tool headers removed; each answered the question from each text alone (or "NOT FOUND") and ranked the
answers. Two independent passes with different label orders; a win counts only when both passes agree. Each text was
cut at 25,000 characters for the judges (about 6,000 tokens, still eight times ShadowCrawLLM's median).

| | ShadowCrawLLM | Crawl4AI | Jina Reader |
|---|---|---|---|
| Pages fetched | 170/200 | 149/200 | **187/200** |
| Question answered from the text (pass 1 / 2) | **149 / 148** | 125 / 126 | 104 / 106 |
| Tokens handed to the model (median) | **715** | 4,995 | 8,573 |
| Time per page (median) | 2.7 s | **2.0 s** | 3.4 s |

| Pairwise (both passes agree) | wins : ties : losses for ShadowCrawLLM |
|---|---|
| ShadowCrawLLM vs Crawl4AI | 49 : 101 : 50 (even) |
| ShadowCrawLLM vs Jina Reader | 68 : 78 : 54 |

Where it is ahead: documentation, encyclopedias and PDFs (against Crawl4AI 10:6, 6:4 and 9:1; against Jina 17:4, 18:2
and 3:5 behind on PDFs). Where it is behind: shops (6:10 against Crawl4AI, 8:11 against Jina) and government pages
(3:10 and 4:11); JavaScript apps and news are mixed. Jina fetched the most pages (it runs in the cloud and gets past more
blocks); ShadowCrawLLM fetched more than Crawl4AI.

Caveats: the 25,000-character cut hit 119 of Jina's and 68 of Crawl4AI's texts and none of ShadowCrawLLM's, so part of
their "not found" comes from the cut (a model with a large context would see more of their text, at 8-12x the tokens).
Crawl4AI and ShadowCrawLLM ran at the same time over the same VPN exit. One run, judged by one model family.

## Earlier comparison on real usage (2026-12-15 to 12-20, version 0.23.0)

34 real page reads, 6 real site questions and 44 real searches from daily use of an earlier version, judged by a
language model that answered only from each tool's text, with blind pairwise judgments in both orders. The queries
are private and not published, so this part is not reproducible; it is reported because it includes tools the
reproducible run does not (Firecrawl, Jina Reader, Tavily).

| Area | Compared with | Result |
|---|---|---|
| Single page with a question | Firecrawl (self-hosted) | even, at half the tokens; Firecrawl faster (0.6 s vs 1.7 s) |
| Single page with a question | Crawl4AI | ahead (14:12:8 pairwise) |
| Single page with a question | Jina Reader (cloud) | **behind** (7:15:12): Jina returns the whole page, about 4x the tokens and 3x the time, and the model answers more completely from it |
| Pages behind bot protection | all of the above | ahead: got through where Firecrawl and Jina were blocked |
| Whole site with a question | firecrawl-local, Crawl4AI | **behind on facts** (7 vs 16 and 12 of 47), even to slightly behind pairwise; 6-28x fewer tokens |
| Crawl speed (25 pages) | firecrawl-local | **behind** (5.8 s vs 1.1 s; crawl speed has improved since) |
| Web search | Tavily (paid API) | **behind** (12:12:20 pairwise; 23 vs 16 "not found") |
| Web search | SearXNG, SearXNG + Crawl4AI | clearly ahead |

## Known weaknesses

- Search depends on DuckDuckGo's HTML results and is behind paid search APIs on breadth. [Your own SearXNG](searxng.md) adds
  a fallback; in our test (30 queries) it answered 29 of 30 on its own at about the same quality, but only
  18 of 30 in a second run an hour later: SearXNG gets blocked by its engines too. Use it as a fallback.
- Questions over a whole site find fewer facts than tools that dump every page; the trade is tokens. Follow-up
  questions via `query_site` cost no new requests.
- Pages come in the language of your VPN exit country unless you pass `options.language` or set
  `engine.profileCountry` (a consistent profile is part of the privacy design).

## Reproduce

See [bench/README.md](../bench/README.md).
