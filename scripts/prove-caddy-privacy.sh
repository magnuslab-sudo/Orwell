#!/usr/bin/env bash
# Proves, against a real Caddy running infra/Caddyfile, what the web container must
# never do:
#
#   1. list a folder of /transferencias/ (a folder with no index.html answers 404);
#   2. write the caller's address, forwarded address or browser in its log, also
#      when a request fails;
#   3. send a year of `immutable` caching with a 404 under /app/assets/;
#   4. believe the X-Forwarded-For of a caller that is not the one proxy named in
#      ENCLAVE_FRONT_PROXY (nobody, when it is not set);
#   5. compress again a file that has its compressed copy next to it.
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
# The copy says something else on purpose: what comes back tells which file was served.
head -c 4000 /dev/zero | tr '\0' 'a' >"$TREE/app/assets/big-abc123.js"
printf 'from the gz copy' | gzip -c >"$TREE/app/assets/big-abc123.js.gz"

ENCLAVE_SITE_ADDRESS=":$PORT" "$CADDY" validate --config "$ROOT/infra/Caddyfile" --adapter caddyfile >/dev/null 2>&1 || { echo "FAIL  infra/Caddyfile does not validate"; exit 1; }
# The Caddyfile serves from /srv and proxies to the compose service `server`. Here
# the tree is the made-up one and the upstream is a closed local port, so a request
# to /_enclave/ fails at once and Caddy logs the failure.
sed -e "s|root \* /srv|root * $TREE|" -e "s|reverse_proxy server:8448|reverse_proxy 127.0.0.1:1|" -e "s|lb_try_duration 30s|lb_try_duration 1s|" "$ROOT/infra/Caddyfile" >"$WORK/Caddyfile"
ENCLAVE_SITE_ADDRESS=":$PORT" "$CADDY" run --config "$WORK/Caddyfile" --adapter caddyfile >"$WORK/caddy.log" 2>&1 &
PID=$!
PID2=""; PID3=""
trap 'kill $PID $PID2 $PID3 2>/dev/null || true; rm -rf "$WORK"' EXIT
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

check "a file with a compressed copy is served from the copy" "from the gz copy" "$(curl -s -H 'Accept-Encoding: gzip' "$B/app/assets/big-abc123.js" | gunzip)"
check "with the type of the original" "text/javascript; charset=utf-8" "$(header Content-Type -H 'Accept-Encoding: gzip' "$B/app/assets/big-abc123.js")"
check "and whole for who cannot read it" 4000 "$(curl -s "$B/app/assets/big-abc123.js" | wc -c | tr -d ' ')"

# Who the server is told the caller is. An upstream that answers with the header it got,
# and the same Caddyfile twice: nobody trusted (standalone) and the proxy trusted.
kill $PID 2>/dev/null; wait $PID 2>/dev/null || true
UP=18082
node -e "require('http').createServer((q, r) => r.end(String(q.headers['x-forwarded-for']))).listen($UP, '127.0.0.1')" & PID3=$!
sed -e "s|reverse_proxy 127.0.0.1:1|reverse_proxy 127.0.0.1:$UP|" "$WORK/Caddyfile" >"$WORK/Caddyfile2"
seen() { # value of ENCLAVE_FRONT_PROXY, or "unset"
  if [ "$1" = unset ]; then unset ENCLAVE_FRONT_PROXY; else export ENCLAVE_FRONT_PROXY="$1"; fi
  ENCLAVE_SITE_ADDRESS=":$PORT" "$CADDY" run --config "$WORK/Caddyfile2" --adapter caddyfile >"$WORK/caddy2.log" 2>&1 & PID2=$!
  for _ in $(seq 1 50); do curl -4 -s -o /dev/null "$B/app/" && break; sleep 0.2; done
  curl -4 -s -H 'X-Forwarded-For: 203.0.113.99' "$B/_enclave/health"
  kill $PID2; wait $PID2 2>/dev/null || true
}
check "with no proxy named, a forged address is thrown away" 127.0.0.1 "$(seen unset)"
check "with another proxy named, it is thrown away too" 127.0.0.1 "$(seen 172.18.0.1/32)"
check "with this proxy named, the address it gives gets through" 1 "$(seen 127.0.0.1/32 | grep -c '^203.0.113.99')"

if [ "$fails" -gt 0 ]; then echo "$fails check(s) failed"; exit 1; fi
echo "all checks passed"
