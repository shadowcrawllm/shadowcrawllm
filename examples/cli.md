# Command line

```sh
shadowcrawllm doctor                       # what is installed, is the VPN up, which tools are on
shadowcrawllm egress                       # only the VPN check; exit code 3 = no tunnel (use it in scripts)
shadowcrawllm tools                        # the tools and their parameters
```

## Read

```sh
# evidence card: title, date, key verbatim quotes
shadowcrawllm read https://www.postgresql.org/support/versioning/

# the passages that answer a question
shadowcrawllm read https://www.postgresql.org/support/versioning/ --question "When does PostgreSQL 13 reach end of life?"

# outline (section structure), whole text
shadowcrawllm read https://www.rfc-editor.org/rfc/rfc9110.html --view outline
shadowcrawllm read https://www.rfc-editor.org/rfc/rfc2324 --view full_text

# PDF or DOCX (also when the URL has no file ending)
shadowcrawllm read https://example.org/report.pdf --question "What was the revenue in 2025?"

# structured data with evidence
shadowcrawllm read https://www.raspberrypi.com/products/raspberry-pi-5/ \
  --extract '{"type":"object","properties":{"cpu":{"type":"string"},"price":{"type":"string"}}}' --json

# browser steps before reading (needs --with-browser)
shadowcrawllm read https://quotes.toscrape.com/js/ --actions '[{"click":"li.next a"},{"waitFor":".quote"}]'
```

## Search

```sh
shadowcrawllm search "ubuntu 24.04 end of standard support"
shadowcrawllm search "rust vs go web backend performance" --scope research
shadowcrawllm search "trafilatura documentation" --results-only
```

## Sites

```sh
shadowcrawllm crawl https://fastapi.tiangolo.com/tutorial/ --question "How do I declare a query parameter with a default?"
shadowcrawllm ask fastapi.tiangolo.com --question "How do I return a 404?"     # no new requests
shadowcrawllm ask fastapi.tiangolo.com --topic "dependency"                    # every page with that word
shadowcrawllm crawl https://example.org/ --urls-only --max-pages 500           # list URLs, read nothing
shadowcrawllm forget site:fastapi.tiangolo.com
```

Note: every CLI call is a fresh process, and memory-only mode keeps nothing between processes. `ask` therefore only
finds sites crawled in the same process, which is how MCP clients use it (one long-running server). On the command
line, put a question on the `crawl` call itself, or set `"engine": {"memoryOnly": false}` to keep pages on disk.

## Output

`--json` prints `{content, details}`: the text the model sees plus the structured details
([all fields](../docs/tools.md#answers)).
