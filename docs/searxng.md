# Your own SearXNG as a second search source

Search uses keyless DuckDuckGo results. If DuckDuckGo blocks you or returns nothing, search fails. A
[SearXNG](https://docs.searxng.org/) instance on your own machine adds a second, independent source. No account, no key.

## Start an instance that keeps nothing

`settings.yml`:

```yaml
use_default_settings: true
general:
  debug: false
server:
  limiter: false
  public_instance: false
  secret_key: "replace with the output of: openssl rand -hex 32"
search:
  formats: [html, json]   # json is required
```

```bash
docker run -d --name searxng --memory 1g --log-driver none --read-only \
  -p 127.0.0.1:8890:8080 \
  -v "$PWD/settings.yml:/etc/searxng/settings.yml:ro" \
  --tmpfs /var/cache/searxng --tmpfs /tmp \
  searxng/searxng
```

`--log-driver none`, `--read-only` and `--tmpfs` keep logs and caches off the disk. Bind it to `127.0.0.1` only.

## Turn it on

```json
{ "engine": { "searxngUrl": "http://127.0.0.1:8890", "searxngMode": "fallback" } }
```

| `searxngMode` | Meaning |
|---|---|
| `fallback` (default) | DuckDuckGo first; SearXNG only when DuckDuckGo fails or has no results. |
| `add` | Ask both at the same time and merge the lists by rank. |
| `first` | SearXNG first; DuckDuckGo only when SearXNG fails. |

## What is protected, and what is not

- The VPN check runs before every request to SearXNG, also on the same machine. No tunnel, no query.
- Only loopback and private addresses are accepted. Public instances are refused: a stranger would read your queries.
- The query is sent in the request body, never in the URL, so it does not end up in access logs.
- **SearXNG itself contacts the search engines.** ShadowCrawLLM checks the tunnel of the machine it runs on, not the
  route of the container. Check it once; both commands must print the same address, the one of your VPN:

  ```bash
  curl -s https://am.i.mullvad.net/ip
  docker exec searxng python3 -c 'import urllib.request as u; print(u.urlopen("https://am.i.mullvad.net/ip").read().decode())'
  ```

  Use a kill switch that also covers forwarded (container) traffic. If SearXNG runs on another machine, that machine
  needs its own tunnel.
- SearXNG forwards each query to several search engines. More engines see it than with DuckDuckGo alone.

Results that do not fit the query are dropped (`checkSearchResults`): at least half of the query's words must appear in
the title, address or snippet. If fewer than three results remain (or, for a shorter list, not all of them), the source counts as failed. Failed
sources are listed in `failed_search_sources`.
