#!/bin/sh
# gx-webfetch M19.2: rs-trafilatura in ein venv bauen und installieren (einmalig, nur mit Freigabe).
#   sh py/einrichten-rs.sh <venv>      z. B. ~/.local/share/shadowcrawllm/venv (das Extraktor-venv)
# Braucht cargo (~/.cargo/bin). Das Bauwerkzeug maturin kommt in ein eigenes Bau-venv neben dem Ziel, nicht ins Ziel.
# Nur Dateien mit passender sha256 (requirements-rs.txt), keine Build-Isolation (sonst laedt pip ein beliebiges
# maturin nach), Cargo --locked. Installiert wird nur das gebaute Rad, ohne weitere Abhaengigkeiten.
set -eu
[ $# -eq 1 ] || { echo "Aufruf: sh $0 <venv>" >&2; exit 2; }
HIER=$(cd "$(dirname "$0")" && pwd)
ZIEL=$1
[ -x "$ZIEL/bin/python" ] || { echo "kein venv: $ZIEL" >&2; exit 2; }
# L7: nur ueber den VPN-Tunnel (fail-closed), nie ueber Proxy-Variablen
unset http_proxy https_proxy HTTP_PROXY HTTPS_PROXY all_proxy ALL_PROXY
python3 -I "$HIER/modelle_laden.py" --ordner "$ZIEL" --nur-tunnel
BAU=$(mktemp -d)
trap 'rm -rf "$BAU"' EXIT
grep '^maturin==' "$HIER/requirements-rs.txt" > "$BAU/bauwerkzeug.txt"
grep '^rs-trafilatura==' "$HIER/requirements-rs.txt" > "$BAU/quelle.txt"
"$ZIEL/bin/python" -m venv "$BAU/venv"  # L7: gleiche Python-Fassung wie das Ziel-venv
"$BAU/venv/bin/pip" install -q --require-hashes --no-deps --only-binary :all: -r "$BAU/bauwerkzeug.txt"
PATH="$BAU/venv/bin:$HOME/.cargo/bin:$PATH" "$BAU/venv/bin/pip" wheel -q --no-cache-dir --require-hashes --no-deps \
  --no-build-isolation --no-binary :all: --config-settings=build-args=--locked -w "$BAU/rad" -r "$BAU/quelle.txt"
"$ZIEL/bin/pip" install -q --no-deps --no-index "$BAU"/rad/rs_trafilatura-*.whl
"$ZIEL/bin/python" -I -c "import rs_trafilatura; print('rs-trafilatura ok')"
