import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import { fetchReport, openapi, qualityServer, report } from "../scripts/quality.ts";

test("QA-01 · OpenAPI matches the report contract and raw traces are rejected", () => {
  assert.deepEqual(JSON.parse(readFileSync("docs/openapi.json", "utf8")), openapi);
  const sample = {
    version: 1, finishedAt: new Date().toISOString(), status: "failed",
    durationMs: 21, bundleBytes: 120000, cases: [{ id: "SAVE-01", status: "failed", durationMs: 19 }],
  };
  assert.ok(report.safeParse(sample).success);
  assert.equal(report.safeParse({ ...sample, trace: "private" }).success, false);
  assert.equal(report.safeParse({ ...sample, cases: [{ ...sample.cases[0], log: "private" }] }).success, false);
});

test("QA-02 · invalid reports return 503 without leaking file contents", async (t) => {
  const server = qualityServer(() => ({ bad: "private" })).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");
  const origin = "http://127.0.0.1:" + addr.port;
  await assert.rejects(fetchReport(origin), /503/);
  assert.deepEqual(await (await fetch(origin + "/v1/quality")).json(), { error: "report_unavailable" });
  assert.equal((await fetch(origin + "/v1/quality", { method: "POST" })).status, 404);
});

test("QA-04 · report → OTLP metrics and logs, including a failed run and collector rejection", async (t) => {
  const { createServer } = await import("node:http");
  const { exportRun } = await import("../scripts/telemetry.ts");
  const sample = report.parse({
    version: 1, finishedAt: "2026-01-01T10:00:00.000Z", status: "failed",
    durationMs: 1200, bundleBytes: 120000, cases: [{ id: "SAVE-01", status: "failed", durationMs: 750 }],
  });
  const received = new Map<string, string>();
  let reject = false;
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    received.set(req.method + " " + req.url, body);
    res.end(reject ? '{"partialSuccess":{"rejectedDataPoints":"1"}}' : "{}");
  }).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");
  await exportRun(sample, addr.port);
  const metrics = JSON.parse(received.get("POST /v1/metrics")!).resourceMetrics[0].scopeMetrics[0].metrics;
  const logs = JSON.parse(received.get("POST /v1/logs")!).resourceLogs[0].scopeLogs[0].logRecords;
  const dashboard = readFileSync("observability/brit.json", "utf8");
  assert.equal(JSON.parse(dashboard).uid, "brit-quality");
  for (const metric of metrics) assert.ok(dashboard.includes(metric.name));
  assert.deepEqual(metrics.map((m: { gauge: { dataPoints: { asDouble: number }[] } }) =>
    m.gauge.dataPoints[0].asDouble), [0, 1.2, 120000, 0.75]);
  assert.equal(logs[0].body.stringValue, "SAVE-01 failed 750 ms");
  assert.equal(logs[0].severityNumber, 17);
  reject = true;
  await assert.rejects(exportRun(sample, addr.port), /rejected metrics/);
});
