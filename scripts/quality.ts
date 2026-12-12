import { createServer } from "node:http";
import { z } from "zod";

// Only test IDs and timings may leave the test runner. Never include player data or traces.
export const report = z.strictObject({
  version: z.literal(1),
  finishedAt: z.iso.datetime(),
  status: z.enum(["passed", "failed", "timedout", "interrupted"]),
  durationMs: z.int().nonnegative(),
  bundleBytes: z.int().positive(),
  cases: z.array(z.strictObject({
    id: z.string().regex(/^[A-Z]+-\d+$/),
    status: z.enum(["passed", "failed", "timedOut", "skipped", "interrupted"]),
    durationMs: z.int().nonnegative(),
  })),
});
export type Report = z.infer<typeof report>;
const endpoint = "/v1/quality";
export function qualityServer(read: () => unknown) {
  return createServer((req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (req.url !== endpoint || req.method !== "GET") {
      res.writeHead(404).end();
      return;
    }
    res.setHeader("Content-Type", "application/json");
    try {
      res.end(JSON.stringify(report.parse(read())));
    } catch {
      res.writeHead(503).end(JSON.stringify({ error: "report_unavailable" }));
    }
  });
}

export async function fetchReport(origin: string) {
  const res = await fetch(origin + endpoint, { signal: AbortSignal.timeout(5000), redirect: "error" });
  if (!res.ok) throw new Error("Quality endpoint returned " + res.status);
  return report.parse(await res.json());
}

const response = (description: string, schema: object) =>
  ({ description, content: { "application/json": { schema } } });
export const openapi = {
  openapi: "3.1.0", info: { title: "Brit Outskirts · local browser checks", version: "1.0.0" },
  servers: [{ url: "http://127.0.0.1:9464" }],
  paths: { [endpoint]: { get: { operationId: "getLatestBrowserRun", responses: {
    200: response("Latest completed Playwright run", z.toJSONSchema(report)),
    503: response("No valid report available", z.toJSONSchema(z.strictObject({ error: z.literal("report_unavailable") }))),
  } } } },
};
