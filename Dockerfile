# ShadowCrawLLM container image (linux/amd64 and linux/arm64).
#   docker build -t shadowcrawllm .                          # core: read, search, crawl (no JavaScript rendering)
#   docker build -t shadowcrawllm --build-arg WITH_BROWSER=1 .   # plus headless Chromium for JavaScript pages
# The build downloads Python and npm packages (and Chromium): build it behind your VPN if that matters to you.
# At run time the strict VPN check applies inside the container: give it a VPN network (see compose.yaml) or set
# "egress": "off" knowingly.
# pinned by digest (multi-arch index); the tag is only a label
FROM node:24.24.0-trixie-slim@sha256:fc3d17e5f2086c620cceb5410af6a7b1e44e6e3079865fbd991101784c896fe6
ARG WITH_BROWSER=0
ARG WITH_SEMANTIC=0
RUN apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends python3 python3-venv iproute2 ca-certificates tini \
 && rm -rf /var/lib/apt/lists/*
RUN useradd -m -u 10001 app
COPY --chown=app:app . /opt/app
USER app
ENV PATH=/home/app/.local/bin:$PATH
RUN sh /opt/app/install.sh --allow-direct \
      $( [ "$WITH_BROWSER" = 1 ] && echo --with-browser ) $( [ "$WITH_SEMANTIC" = 1 ] && echo --with-semantic ) \
 && printf '{\n  "egress": "strict"\n}\n' > /home/app/.config/shadowcrawllm/config.json
USER root
RUN if [ "$WITH_BROWSER" = 1 ]; then \
      node /home/app/.local/share/shadowcrawllm/steuerung/node_modules/patchright-core/cli.js install-deps chromium-headless-shell \
      && rm -rf /var/lib/apt/lists/*; fi
USER app
WORKDIR /home/app
ENTRYPOINT ["/usr/bin/tini", "--", "shadowcrawllm"]
CMD ["mcp"]
