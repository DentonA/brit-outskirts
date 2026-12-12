import test from "node:test";
import { once } from "node:events";
import { mkdtempSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { PactV3, Verifier } from "@pact-foundation/pact";
import { fetchReport, qualityServer } from "../scripts/quality.ts";

test("QA-03 · downstream client and live provider agree on success and missing reports", async (t) => {
  // Pact JS forwards even localhost through HTTP_PROXY, ignoring NO_PROXY.
  // This isolated test process talks only to its own loopback servers.
  delete process.env.HTTP_PROXY;
  delete process.env.HTTPS_PROXY;
  process.env.PACT_DO_NOT_TRACK = "true";
  const dir = mkdtempSync(join(tmpdir(), "brit-pacts-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const provider = "BritQuality";
  const pact = new PactV3({ consumer: "BritObserver", provider, dir, logLevel: "error" });
  const sample = {
    version: 1, finishedAt: "2026-01-01T10:00:00.000Z", status: "passed", durationMs: 125,
    bundleBytes: 120000, cases: [{ id: "SAVE-01", status: "passed", durationMs: 100 }],
  };
  const request = { method: "GET", path: "/v1/quality" };
  const headers = { "Content-Type": "application/json" };
  pact.given("completed").uponReceiving("a request for browser results").withRequest(request)
    .willRespondWith({ status: 200, headers, body: sample });
  await pact.executeTest(async ({ url }) => assert.deepEqual(await fetchReport(url), sample));
  pact.given("missing").uponReceiving("a request before a run").withRequest(request)
    .willRespondWith({ status: 503, headers, body: { error: "report_unavailable" } });
  await pact.executeTest(async ({ url }) => assert.rejects(fetchReport(url), /503/));

  let latest: unknown;
  const server = qualityServer(() => latest).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");
  const pactUrls = readdirSync(dir).filter((file) => file.endsWith(".json")).map((file) => join(dir, file));
  assert.equal(pactUrls.length, 1);
  await new Verifier({
    provider, providerBaseUrl: "http://127.0.0.1:" + addr.port, pactUrls, logLevel: "error",
    stateHandlers: {
      completed: async () => { latest = sample; },
      missing: async () => { latest = undefined; },
    },
  }).verifyProvider();
});
