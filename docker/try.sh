#!/bin/sh
# Tries a built image (needs WITH_BROWSER=1): the VPN check refuses without a VPN, the self-test passes, a JavaScript page is
# rendered inside the browser sandbox, and with compose.yaml everything leaves through the tunnel of the VPN container. For the
# last part a second container plays the VPN provider (WireGuard on this machine), so no account is needed.
#   sh docker/try.sh <image>
set -eu
IMAGE=${1:?usage: sh docker/try.sh <image>}
cd "$(dirname "$0")/.."
TMP=$(mktemp -d)
COMPOSE="docker compose -p shadowcrawl-try -f compose.yaml -f docker/try.compose.yaml"
export IMAGE WG_CONF="$TMP/wg0.conf" WIREGUARD_PRIVATE_KEY=x WIREGUARD_ADDRESSES=x
cleanup() { $COMPOSE down -v --timeout 2 >/dev/null 2>&1 || true; rm -rf "$TMP"; }
trap cleanup EXIT
fail() { echo "FAIL $*" >&2; exit 1; }
run() { docker run --rm -i --read-only --tmpfs /tmp:exec --cap-drop ALL --security-opt no-new-privileges:true --security-opt seccomp=docker/seccomp-browser.json "$@"; }

echo "--- without a VPN: refused"
run "$IMAGE" read https://example.org/ > "$TMP/no.txt" || true
grep -q "no VPN tunnel - nothing was sent" "$TMP/no.txt" || fail "the request was not refused: $(cat "$TMP/no.txt")"

echo "--- self-test"
run "$IMAGE" selftest || fail "self-test"

echo "--- render inside the browser sandbox (VPN check off, on purpose)"
echo '{ "egress": "off" }' > "$TMP/off.json"; chmod 755 "$TMP"; chmod 644 "$TMP/off.json"
run -v "$TMP/off.json:/c.json:ro" -e SHADOWCRAWLLM_CONFIG=/c.json "$IMAGE" read https://quotes.toscrape.com/js/ --question "What does Einstein say about the world?" --json > "$TMP/js.json" || true
grep -q '"rendered": true' "$TMP/js.json" && grep -q '"sandbox": true' "$TMP/js.json" || fail "not rendered in the sandbox: $(head -c 1500 "$TMP/js.json")"

echo "--- compose.yaml with a WireGuard tunnel"
$COMPOSE build -q provider
wg() { docker run --rm -i --entrypoint wg shadowcrawl-try-provider "$@"; }
SERVER=$(wg genkey); CLIENT=$(wg genkey)
SERVER_PUB=$(echo "$SERVER" | wg pubkey); CLIENT_PUB=$(echo "$CLIENT" | wg pubkey)
( umask 077; printf '[Interface]\nPrivateKey = %s\nListenPort = 51820\n[Peer]\nPublicKey = %s\nAllowedIPs = 10.99.0.2/32\n' "$SERVER" "$CLIENT_PUB" > "$WG_CONF" )
export WIREGUARD_PRIVATE_KEY="$CLIENT" WIREGUARD_ADDRESSES=10.99.0.2/32 WIREGUARD_PUBLIC_KEY="$SERVER_PUB" WIREGUARD_ENDPOINT_IP=172.31.99.2 WIREGUARD_ENDPOINT_PORT=51820
$COMPOSE up -d provider vpn
i=0; until [ "$(docker inspect -f '{{.State.Health.Status}}' shadowcrawl-try-vpn-1)" = healthy ]; do i=$((i + 1)); [ $i -lt 60 ] || { $COMPOSE logs vpn | tail -40; fail "the VPN container does not come up"; }; sleep 2; done
$COMPOSE run --rm -T shadowcrawllm doctor || fail "doctor behind the VPN container"
$COMPOSE run --rm -T shadowcrawllm read https://example.org/ --question "What is this domain for?" --json > "$TMP/vpn.json" || true
grep -q '"ok": true' "$TMP/vpn.json" || fail "read behind the VPN container: $(head -c 1500 "$TMP/vpn.json")"
echo "--- the VPN container's tunnel goes away: refused again"
docker exec shadowcrawl-try-vpn-1 ip link del tun0 || fail "tunnel interface not found"
$COMPOSE run --rm -T shadowcrawllm read https://example.org/ > "$TMP/gone.txt" || true
grep -q "nothing was sent" "$TMP/gone.txt" || fail "not refused after the tunnel was gone: $(head -c 800 "$TMP/gone.txt")"
echo "all passed"
