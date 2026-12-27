#!/bin/sh
# Installer (Linux x86_64 / aarch64). No root needed; installs into <ENV>_HOME (default ~/.local/share/<cmd>).
#
#   sh install.sh [--with-browser] [--with-semantic] [--allow-direct] [--bin-dir DIR]
#
# Required:  node >= 22 with npm, python3 >= 3.11 with venv, iproute2 (VPN check).
# Optional:  --with-browser   patchright-core + Chromium headless shell, stable channel (renders JavaScript pages)
#            its system libraries, once, as root: node <data directory>/steuerung/node_modules/patchright-core/cli.js install-deps chromium-headless-shell
#            --with-semantic  local models for question ranking (~800 MB, needs python >= 3.12); else BM25
#            tesseract-ocr + poppler-utils from your distribution for scanned PDFs
# Privacy:   every download (PyPI, npm, browser, model) only starts after the VPN egress check passes
#            (config "egress", default strict). --allow-direct skips that check for this install only.
set -eu

HERE=$(cd "$(dirname "$0")" && pwd)
CORE=$(cd "$HERE/.." && pwd)
command -v node >/dev/null 2>&1 || { echo "install: node not found (need >= 22)" >&2; exit 1; }
brand() { node --input-type=module -e "import * as b from '$HERE/lib/brand.mjs'; process.stdout.write(b.$1)"; }
NAME=$(brand NAME); CMD=$(brand CMD); ENV=$(brand ENV)
eval "APP_HOME=\${${ENV}_HOME:-}"; eval "CONFIG=\${${ENV}_CONFIG:-}"
APP_HOME=${APP_HOME:-${XDG_DATA_HOME:-$HOME/.local/share}/$CMD}
CONFIG=${CONFIG:-${XDG_CONFIG_HOME:-$HOME/.config}/$CMD/config.json}
BIN_DIR=$HOME/.local/bin
WITH_BROWSER=0
WITH_SEMANTIC=0
ALLOW_DIRECT=0
while [ $# -gt 0 ]; do
  case "$1" in
    --with-browser) WITH_BROWSER=1 ;;
    --with-semantic) WITH_SEMANTIC=1 ;;
    --allow-direct) ALLOW_DIRECT=1 ;;
    --bin-dir) BIN_DIR=$2; shift ;;
    -h|--help) sed -n 2,12p "$0"; exit 0 ;;
    *) echo "install.sh: unknown option $1" >&2; exit 2 ;;
  esac
  shift
done

say() { printf '%s\n' "$CMD install: $*"; }
die() { printf '%s\n' "$CMD install: ERROR: $*" >&2; exit 1; }

# --- requirements -----------------------------------------------------------------------------------------------
command -v npm >/dev/null 2>&1 || die "npm not found"
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
[ "$NODE_MAJOR" -ge 22 ] || die "node $NODE_MAJOR found, need >= 22"
command -v python3 >/dev/null 2>&1 || die "python3 not found (need >= 3.11 with venv)"
python3 -c 'import sys, venv; sys.exit(0 if sys.version_info >= (3, 11) else 1)' || die "python3 >= 3.11 with the venv module required"
if [ "$WITH_SEMANTIC" = 1 ]; then python3 -c 'import sys; sys.exit(0 if (3, 12) <= sys.version_info[:2] <= (3, 14) else 1)' || die "--with-semantic needs python3 3.12, 3.13 or 3.14"; fi
case "$(uname -s)-$(uname -m)" in
  Linux-x86_64|Linux-aarch64) ;;
  *) die "only Linux x86_64 and aarch64 are supported (found $(uname -s)-$(uname -m))" ;;
esac

mkdir -p "$APP_HOME" "$(dirname "$CONFIG")"
chmod 700 "$APP_HOME"
export "${ENV}_HOME=$APP_HOME" "${ENV}_CONFIG=$CONFIG"
if [ ! -f "$CONFIG" ]; then
  printf '{\n  "egress": "strict",\n  "tools": "split",\n  "englishOutput": true,\n  "polite": false,\n  "engine": {}\n}\n' > "$CONFIG"
  say "wrote default config $CONFIG (egress strict: nothing leaves without a VPN tunnel)"
fi

# --- privacy gate: VPN egress before any download -----------------------------------------------------------------
if [ "$ALLOW_DIRECT" = 1 ]; then
  say "--allow-direct: downloads run WITHOUT the VPN check"
else
  if ! node "$HERE/cli.mjs" egress; then
    die "no VPN tunnel detected - nothing downloaded. Connect your VPN (WireGuard, Mullvad, Tailscale exit node, OpenVPN tun), or run with --allow-direct, or set \"egress\": \"off\" in $CONFIG (not recommended)"
  fi
fi

# --- extractor venv (required) ------------------------------------------------------------------------------------
if [ ! -x "$APP_HOME/venv/bin/python" ]; then
  say "creating python venv"
  python3 -m venv "$APP_HOME/venv"
fi
say "installing extractor (trafilatura) into the venv"
"$APP_HOME/venv/bin/pip" install --quiet --disable-pip-version-check --require-hashes --no-deps --only-binary :all: -r "$HERE/requirements.txt"
# compiled once here: the helpers run with -B and never write into this directory later
"$APP_HOME/venv/bin/python" -m compileall -q "$CORE/py" || true

# --- Chrome-TLS transport (required) ------------------------------------------------------------------------------
say "installing wreq-js transport"
mkdir -p "$APP_HOME/node"
cp "$CORE/transport/package.json" "$CORE/transport/package-lock.json" "$APP_HOME/node/"
(cd "$APP_HOME/node" && npm ci --ignore-scripts --no-audit --no-fund --loglevel=error)

# --- browser (optional) -------------------------------------------------------------------------------------------
if [ "$WITH_BROWSER" = 1 ]; then
  say "installing patchright-core and Chromium headless shell"
  mkdir -p "$APP_HOME/steuerung"
  cp "$CORE/steuerung/package.json" "$CORE/steuerung/package-lock.json" "$APP_HOME/steuerung/"
  (cd "$APP_HOME/steuerung" && npm ci --ignore-scripts --no-audit --no-fund --loglevel=error)
  python3 -I "$HERE/get_browser.py" "$APP_HOME/browsers" \
    || say "browser download failed; JavaScript pages stay unrendered (try again with --with-browser)"
fi

# --- semantic ranking (optional) ----------------------------------------------------------------------------------
if [ "$WITH_SEMANTIC" = 1 ]; then
  say "installing semantic ranking (three models, about 800 MB)"
  [ -x "$APP_HOME/venv-frage/bin/python" ] || python3 -m venv "$APP_HOME/venv-frage"
  "$APP_HOME/venv-frage/bin/pip" install --quiet --disable-pip-version-check --require-hashes --no-deps --only-binary :all: -r "$CORE/py/requirements-frage.txt"
  # modelle_laden.py checks a Tailscale exit node itself; the egress check above already passed, so hand it a status
  # that says so (or skip with --allow-direct). Files are verified by size and sha256 from py/modelle.json.
  STATUS="$APP_HOME/.egress-ok.json"
  printf '{"BackendState":"Running","ExitNodeStatus":{"Online":true},"Peer":{"p":{"ExitNode":true,"Online":true,"DNSName":"egress-checked."}}}\n' > "$STATUS"
  "$APP_HOME/venv-frage/bin/python" -I "$CORE/py/modelle_laden.py" --ordner "$APP_HOME/modelle" --modell alle --status-datei "$STATUS"
  rm -f "$STATUS"
fi

# --- command ------------------------------------------------------------------------------------------------------
mkdir -p "$BIN_DIR"
cat > "$BIN_DIR/$CMD" <<EOF
#!/bin/sh
ulimit -c 0  # no memory image on disk after a crash
exec node "$HERE/cli.mjs" "\$@"
EOF
chmod 755 "$BIN_DIR/$CMD"
say "command: $BIN_DIR/$CMD"

node "$HERE/cli.mjs" doctor || say "doctor reports problems (see above)"
say "MCP config: {\"mcpServers\": {\"$CMD\": {\"command\": \"$BIN_DIR/$CMD\", \"args\": [\"mcp\"]}}}"
case ":$PATH:" in *":$BIN_DIR:"*) ;; *) say "note: $BIN_DIR is not on your PATH" ;; esac
