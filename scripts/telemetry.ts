import { report, type Report } from "./quality.ts";

const attr = (key: string, stringValue: string) => ({ key, value: { stringValue } });
const resource = { attributes: [attr("service.name", "brit-quality")] };
const scope = { name: "brit.playwright" };

// OTLP/HTTP JSON, only on explicit request. Preserve the time of the run, not the export.
export function signals(input: Report) {
  const run = report.parse(input);
  const timeUnixNano = String(BigInt(Date.parse(run.finishedAt)) * 1_000_000n);
  const point = (asDouble: number, attributes: ReturnType<typeof attr>[] = []) =>
    ({ timeUnixNano, asDouble, attributes });
  const metrics = [
    { name: "brit_run_ok", gauge: { dataPoints: [point(Number(run.status === "passed"))] } },
    { name: "brit_run_seconds", gauge: { dataPoints: [point(run.durationMs / 1000)] } },
    { name: "brit_bundle_bytes", gauge: { dataPoints: [point(run.bundleBytes)] } },
    { name: "brit_case_seconds", gauge: { dataPoints: run.cases.map((c) =>
      point(c.durationMs / 1000, [attr("scenario", c.id)])) } },
  ];
  const logRecords = run.cases.map((c) => ({
    timeUnixNano, severityNumber: c.status === "passed" ? 9 : c.status === "skipped" ? 13 : 17,
    body: { stringValue: c.id + " " + c.status + " " + c.durationMs + " ms" },
    attributes: [attr("scenario", c.id), attr("result", c.status)],
  }));
  return {
    metrics: { resourceMetrics: [{ resource, scopeMetrics: [{ scope, metrics }] }] },
    logs: { resourceLogs: [{ resource, scopeLogs: [{ scope, logRecords }] }] },
  };
}

export async function exportRun(input: Report, port = 4318) {
  for (const [type, payload] of Object.entries(signals(input))) {
    const res = await fetch("http://127.0.0.1:" + port + "/v1/" + type, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload), redirect: "error", signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error("OTLP " + type + " returned " + res.status);
    const result = await res.json();
    const partial = result.partialSuccess;
    if (partial && (Number(partial.rejectedDataPoints) > 0 || Number(partial.rejectedLogRecords) > 0)) {
      throw new Error("Collector rejected " + type);
    }
  }
}
