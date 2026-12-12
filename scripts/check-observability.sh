#!/usr/bin/env bash
# Run only against the disposable Compose stack for this checkout.
set -euo pipefail
compose=(docker compose -f observability/compose.yaml)
"${compose[@]}" up -d --wait --wait-timeout 210
node --import tsx scripts/serve.ts &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT
curl -fsS --retry 8 --retry-connrefused --retry-delay 1 http://127.0.0.1:9464/v1/quality >/dev/null
npm run qa:observe
base=http://127.0.0.1:3000/api
for attempt in {1..30}; do
  if curl -fsS "$base/dashboards/uid/brit-quality" | jq -e '.dashboard.panels | length == 5' >/dev/null &&
    curl -fsSG "$base/datasources/proxy/uid/prometheus/api/v1/query" --data-urlencode 'query=last_over_time(brit_run_ok[1h])' |
      jq -e '.data.result[0].value[1] == "1"' >/dev/null &&
    curl -fsSG "$base/datasources/proxy/uid/loki/loki/api/v1/query_range" --data-urlencode 'query={service_name="brit-quality"} |= "OFFLINE-01 passed"' |
      jq -e '.data.result | length > 0' >/dev/null; then
    echo "Grafana dashboard, Prometheus sample and Loki event verified"
    exit 0
  fi
  sleep 2
done
"${compose[@]}" ps
echo '::error::Check the dashboard, datasource UIDs and OTLP export in docs/observability.md.'
exit 1
