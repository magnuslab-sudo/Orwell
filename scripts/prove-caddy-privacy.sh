#!/usr/bin/env bash
# Proves, against a real Caddy running infra/Caddyfile, what the web container must
# never do:
#
#   1. list a folder of /transferencias/ (a folder with no index.html answers 404);
#   2. write the caller's address, forwarded address or browser in its log, also
#      when a request fails;
#   3. send a year of `immutable` caching with a 404 under /app/assets/.
#
#   bash scripts/prove-caddy-privacy.sh                      # caddy from PATH
#   CADDY=/path/to/caddy bash scripts/prove-caddy-privacy.sh
#
# Serves a small made-up tree on port 18081. Does not touch production.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CADDY="${CADDY:-caddy}"
PORT=18081
WORK="$(mktemp -d)"
TREE="$WORK/srv"
mkdir -p "$TREE/transferencias/d-0123456789abcdef" "$TREE/transferencias/no-index" "$TREE/app/assets"
printf 'pdf' >"$TREE/transferencias/d-0123456789abcdef/Document.pdf"
printf 'x' >"$TREE/transferencias/no-index/installer.exe"
printf '<!doctype html><title>downloads</title>' >"$TREE/transferencias/index.html"
printf '<!doctype html><title>app</title>' >"$TREE/app/index.html"
printf 'console.log(1)' >"$TREE/app/assets/index-abc123.js"

ENCLAVE_SITE_ADDRESS=":$PORT" "$CADDY" validate --config "$ROOT/infra/Caddyfile" --adapter caddyfile >/dev/null 2>&1 || { echo "FAIL  infra/Caddyfile does not validate"; exit 1; }
# The Caddyfile serves from /srv and proxies to the compose service `server`. Here
# the tree is the made-up one and the upstream is a closed local port, so a request
# to /_enclave/ fails at once and Caddy logs the failure.
sed -e "s|root \* /srv|root * $TREE|" -e "s|reverse_proxy server:8448|reverse_proxy 127.0.0.1:1|" -e "s|lb_try_duration 30s|lb_try_duration 1s|" "$ROOT/infra/Caddyfile" >"$WORK/Caddyfile"
ENCLAVE_SITE_ADDRESS=":$PORT" "$CADDY" run --config "$WORK/Caddyfile" --adapter caddyfile >"$WORK/caddy.log" 2>&1 &
PID=$!
trap 'kill $PID 2>/dev/null || true; rm -rf "$WORK"' EXIT
for _ in $(seq 1 50); do curl -s -o /dev/null "http://127.0.0.1:$PORT/app/" && break; sleep 0.2; done

fails=0
check() { # description, expected, got
  if [ "$2" = "$3" ]; then echo "ok    $1"; else echo "FAIL  $1: expected '$2', got '$3'"; fails=$((fails + 1)); fi
}
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
header() { curl -s -o /dev/null -D - "${@:2}" | tr -d '\r' | awk -F': ' -v h="$1" 'tolower($1) == tolower(h) { print $2 }'; }
B="http://127.0.0.1:$PORT"

check "a downloads folder with no index.html is not listed" 404 "$(code "$B/transferencias/no-index/")"
check "the private folder itself is not listed" 404 "$(code "$B/transferencias/d-0123456789abcdef/")"
check "a file in a downloads folder is still served" 200 "$(code "$B/transferencias/no-index/installer.exe")"
check "a document in the private folder is still served" 200 "$(code "$B/transferencias/d-0123456789abcdef/Document.pdf")"
check "the private folder tells crawlers to stay out" "noindex, nofollow" "$(header X-Robots-Tag "$B/transferencias/d-0123456789abcdef/Document.pdf")"
check "the downloads page is still served" 200 "$(code -H 'Accept-Language: en' "$B/transferencias/")"
check "an asset that exists is cached for a year" "public, max-age=31536000, immutable" "$(header Cache-Control "$B/app/assets/index-abc123.js")"
check "an asset that does not exist answers 404" 404 "$(code "$B/app/assets/index-gone.js")"
check "and that 404 is not cached for a year" "" "$(header Cache-Control "$B/app/assets/index-gone.js" | grep immutable || true)"

# A request that fails upstream, with a forwarded address and a browser name that
# appear nowhere else. Then nothing of the caller may be in the log.
check "a request to a dead upstream answers 502" 502 "$(code --max-time 20 -X POST -H 'X-Forwarded-For: 203.0.113.99' -H 'X-Real-IP: 203.0.113.99' -H 'User-Agent: ProbeAgent/9.9' -H 'Sec-Ch-Ua: "ProbeBrand";v="9"' "$B/_enclave/denuncia/caixa")"
sleep 0.5
check "the log has no caller address field" 0 "$(grep -c -E 'client_ip|remote_ip|remote_port' "$WORK/caddy.log" || true)"
check "the log has no forwarded address" 0 "$(grep -c -F '203.0.113.99' "$WORK/caddy.log" || true)"
check "the log has no browser" 0 "$(grep -c -E 'ProbeAgent|ProbeBrand|User-Agent' "$WORK/caddy.log" || true)"
check "the log has no request headers at all" 0 "$(grep -c -F '"headers"' "$WORK/caddy.log" || true)"
check "the failure itself is still logged, by path and status" 1 "$(grep -c -F '/_enclave/denuncia/caixa' "$WORK/caddy.log" || true)"

if [ "$fails" -gt 0 ]; then echo "$fails check(s) failed"; exit 1; fi
echo "all checks passed"
