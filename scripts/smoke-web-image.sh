#!/usr/bin/env bash
# Starts a built web image in front of a small stand-in API and checks what a release depends on: pages, static files,
# the /v1 proxy, a live stream, several processes, recovery when one dies, and a quick clean stop.
# Usage: scripts/smoke-web-image.sh <image>      (Linux with Docker and Node; used by CI)
set -euo pipefail

IMAGE="${1:?usage: smoke-web-image.sh <image>}"
NAME="sportexus-web-smoke"
WEB="http://127.0.0.1:8099"

node -e '
  require("http").createServer((req, res) => {
    if (req.url.includes("/realtime/stream")) {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write("event: ping\n\n");
      return;
    }
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ url: req.url, ip: req.headers["x-sportexus-client-ip"] }));
  }).listen(8098, "127.0.0.1");
' &
API_PID=$!

cleanup() {
  kill "$API_PID" 2>/dev/null || true
  docker rm -f "$NAME" >/dev/null 2>&1 || true
}
trap cleanup EXIT

fail() {
  echo "FAIL $1" >&2
  docker logs "$NAME" >&2 || true
  exit 1
}

docker run -d --name "$NAME" --network host -e PORT=8099 -e WEB_WORKERS=2 \
  -e INTERNAL_API_URL=http://127.0.0.1:8098 -e WEB_TRUSTED_PROXY_HOPS=1 \
  -e INTERNAL_PROXY_SECRET=smoke-test-secret-0123456789-abcdefghij "$IMAGE" >/dev/null

for _ in $(seq 1 60); do
  curl -fsS --max-time 10 -o /dev/null "$WEB/login" 2>/dev/null && break
  sleep 0.5
done

page="$(curl -fsS --max-time 10 "$WEB/login")" || fail "the login page opens"
asset="$(grep -oE '/_next/static/[^"\\]+\.js' <<<"$page" | head -1)"
[ -n "$asset" ] || fail "the login page names its scripts"
curl -fsS --max-time 10 -o /dev/null "$WEB$asset" || fail "static files are served"
curl -fsS --max-time 10 -o /dev/null "$WEB/sw.js" || fail "public files are served"
echo "PASS pages and files"

answer="$(curl -fsS --max-time 10 -H 'X-Forwarded-For: 6.6.6.6, 41.33.10.20' "$WEB/v1/players?limit=1")" || fail "/v1 is proxied"
[ "$answer" = '{"url":"/v1/players?limit=1","ip":"41.33.10.20"}' ] || fail "/v1 answer: $answer"
echo "PASS /v1 proxy"

# Next renames its processes to "next-server"; the supervisor keeps the name of the script.
processes() { docker top "$NAME" -eo pid,args | grep -E '[w]eb-server\.js|[n]ext-server'; }
workers() { processes | wc -l; }
[ "$(workers)" = 3 ] || fail "one supervisor and two web processes run"
victim="$(processes | grep '[n]ext-server' | awk '{print $1}' | tail -1)"
sudo kill -9 "$victim"
# A connection handed to the process at the moment it died gets no answer, so each try has its own time limit.
sleep 0.5
curl -fsS -o /dev/null --max-time 5 --retry 3 --retry-all-errors "$WEB/v1/x" || fail "it answers after one process died"
sleep 4
[ "$(workers)" = 3 ] || fail "the dead process is replaced"
echo "PASS recovery"

curl -sN "$WEB/v1/realtime/stream" >/dev/null &
sleep 1
started=$(date +%s)
docker stop -t 30 "$NAME" >/dev/null
took=$(($(date +%s) - started))
code="$(docker inspect -f '{{.State.ExitCode}}' "$NAME")"
[ "$code" = 0 ] || fail "clean stop (exit code $code)"
[ "$took" -lt 9 ] || fail "quick stop with a live stream open (${took}s)"
echo "PASS clean stop in ${took}s"
