import { mkdirSync, statSync, writeFileSync } from "node:fs";
import type { Reporter, FullResult, TestCase, TestResult } from "@playwright/test/reporter";
import { report, type Report } from "./quality.ts";

export default class QualityReporter implements Reporter {
  private cases: Report["cases"] = [];
  onTestEnd(test: TestCase, result: TestResult) {
    const id = /^[A-Z]+-\d+\b/.exec(test.title)?.[0] ?? "OTHER-00";
    this.cases.push({ id, status: result.status, durationMs: result.duration });
  }
  onEnd(result: FullResult) {
    const summary = report.parse({
      version: 1, finishedAt: new Date().toISOString(), status: result.status,
      durationMs: Math.round(result.duration), bundleBytes: statSync("dist/index.html").size,
      cases: this.cases,
    });
    mkdirSync("test-results", { recursive: true });
    writeFileSync("test-results/quality.json", JSON.stringify(summary, null, 2) + "\n");
  }
}
