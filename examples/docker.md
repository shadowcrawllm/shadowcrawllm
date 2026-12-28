# Docker

## Get the image

```sh
docker pull ghcr.io/shadowcrawllm/shadowcrawllm:latest   # or a fixed version, e.g. :v0.38.1
docker tag ghcr.io/shadowcrawllm/shadowcrawllm:latest shadowcrawllm:local   # the name compose.yaml uses
docker tag shadowcrawllm:local shadowcrawllm                                # the name in the commands below
```

It is built on GitHub for x86_64 and aarch64 from the tagged source and contains the headless browser, not the ranking models
(questions use word ranking). `docker/seccomp-browser.json` and `compose.yaml` come with this repository.

## Or build it

```sh
docker build -t shadowcrawllm .                              # read, search, crawl (no JavaScript rendering)
docker build -t shadowcrawllm --build-arg WITH_BROWSER=1 .   # plus headless Chromium (~400 MB more)
docker build -t shadowcrawllm --build-arg WITH_SEMANTIC=1 .  # plus the local ranking models (~800 MB)
docker tag shadowcrawllm shadowcrawllm:local                 # for compose.yaml
```

The build downloads packages from PyPI and npm (and Chromium). Build it behind your VPN if your build host's IP
matters to you.

## Run behind a VPN container (recommended)

`compose.yaml` starts [gluetun](https://github.com/qdm12/gluetun), which supports most VPN providers, and runs
ShadowCrawLLM inside gluetun's network namespace. Its traffic can only leave through the tunnel, and the strict VPN
check inside the container sees the tunnel interface.

```sh
cp .env.example .env    # or write .env yourself: WIREGUARD_PRIVATE_KEY=..., WIREGUARD_ADDRESSES=...
docker compose up -d vpn
docker compose run --rm shadowcrawllm doctor
docker compose run --rm shadowcrawllm read https://www.rfc-editor.org/rfc/rfc2324 --question "What is HTCPCP?"
docker compose run --rm -T shadowcrawllm mcp   # for MCP clients
```

For a provider other than plain WireGuard, change the `vpn` service as the gluetun wiki describes for your provider.

## Run without a VPN container

On a host whose whole network already goes through a VPN, `--network host` lets the check see the host's tunnel:

```sh
docker run --rm -i --network host shadowcrawllm mcp
```

With Docker's default bridge network the check sees only the container's `eth0` and refuses every request. That is
intended. To run without any VPN, knowingly:

```sh
docker run --rm -i -e SHADOWCRAWLLM_CONFIG=/tmp/c.json --entrypoint sh shadowcrawllm \
  -c 'echo "{\"egress\":\"off\"}" > /tmp/c.json && exec shadowcrawllm mcp'
```

## Hardening

The compose service runs read-only with a tmpfs for `/tmp` (mounted `exec`: the browser starts a helper from there), without new privileges, as an unprivileged user. By hand: `docker run --read-only --tmpfs /tmp:exec --security-opt no-new-privileges:true ...`. 

Chromium's own sandbox needs user namespaces, which Docker's default seccomp profile blocks; without them JavaScript pages are
not rendered. `compose.yaml` therefore uses [docker/seccomp-browser.json](../docker/seccomp-browser.json): the default
rules of Docker Engine 29.10 plus one rule that allows `clone`, `setns`, `unshare` and `chroot`. By hand:

```sh
docker run --rm -i --read-only --tmpfs /tmp:exec --cap-drop ALL --security-opt no-new-privileges:true \
  --security-opt seccomp=docker/seccomp-browser.json shadowcrawllm doctor
```

If the sandbox still fails (some hosts block user namespaces for containers as well), use the container without rendering, or set
`"engine": { "browserSandbox": "off" }` knowingly: the container is then the only boundary.
