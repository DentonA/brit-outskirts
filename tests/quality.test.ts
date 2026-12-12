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
