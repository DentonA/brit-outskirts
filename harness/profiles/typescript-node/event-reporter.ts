// node:test reporter that records every test outcome as JSON lines, plus run start/end markers.
// Unlike scripts/rule-reporter.ts it keeps failures, skips, todos and cancellations, so a missing or
// skipped expected test is visible to the manifest evaluator (EVID-02).
import type { TestEvent } from "node:test/reporters";

export interface TestRecord {
  type: "test";
  name: string;
  file: string | null;
  nesting: number;
  status: "pass" | "fail" | "skip" | "todo" | "cancelled";
  durationMs: number | null;
  error?: string;
  failure?: { name: string | null; code: string | null; failureType: string | null };
  failureKind?: "assertion" | "error";
}
export type EventLine = { type: "run:start"; at: string; runId: string | null } | TestRecord | { type: "run:end"; at: string; counts: Record<string, number> };

export default async function* events(source: AsyncIterable<TestEvent>) {
  // HARNESS_RUN_ID binds this log to the run the harness started; a leftover log from an earlier run
  // carries another id and is rejected as stale.
  yield JSON.stringify({ type: "run:start", at: new Date().toISOString(), runId: process.env.HARNESS_RUN_ID ?? null }) + "\n";
  const counts: Record<string, number> = { pass: 0, fail: 0, skip: 0, todo: 0, cancelled: 0 };
  for await (const event of source) {
    if (event.type !== "test:pass" && event.type !== "test:fail") continue;
    const data = event.data as {
      name: string; file?: string; nesting: number; skip?: boolean | string; todo?: boolean | string;
      details: { duration_ms?: number; error?: { cause?: unknown; failureType?: string; message?: string } };
    };
    const failure = data.details.error;
    const cancelled = failure?.failureType === "cancelledByParent" || failure?.failureType === "testTimeoutFailure";
    const status: TestRecord["status"] = data.skip !== undefined && data.skip !== false ? "skip"
      : data.todo !== undefined && data.todo !== false ? "todo"
      : event.type === "test:pass" ? "pass" : cancelled ? "cancelled" : "fail";
    counts[status]!++;
    const record: TestRecord = {
      type: "test", name: data.name, file: data.file ?? null, nesting: data.nesting, status,
      durationMs: data.details.duration_ms ?? null,
    };
    if (status === "fail") {
      const cause = failure?.cause as (Error & { code?: string }) | undefined;
      record.error = String(cause?.message ?? failure?.message ?? "").slice(0, 500);
      // Distinguishes a semantic assertion failure (AssertionError) from crashes such as TypeError,
      // import errors or hook failures (failureType), which are infrastructure, not detection.
      record.failure = { name: cause?.name ?? null, code: cause?.code ?? null, failureType: failure?.failureType ?? null };
      record.failureKind = cause?.name === "AssertionError" && failure?.failureType === "testCodeFailure" ? "assertion" : "error";
    }
    yield JSON.stringify(record) + "\n";
  }
  yield JSON.stringify({ type: "run:end", at: new Date().toISOString(), counts }) + "\n";
}
