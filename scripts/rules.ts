import { readFileSync } from "node:fs";
import { report } from "./quality.ts";

export function checkRules(markdown: string, node: string[], browser: string[]) {
  const entries = markdown.split("\n").filter((line) => line.startsWith("| ")).slice(2);
  if (!entries.length) throw new Error("Missing acceptance table in docs/prd.md");
  const checked = new Set<string>();
  for (const line of entries) {
    const [, id, layer] = line.split("|").map((cell) => cell.trim());
    if (!/^[A-Z]+-\d+$/.test(id) || checked.has(id)) throw new Error("Invalid or duplicate PRD id: " + id);
    const passed = layer === "Node" ? node : layer === "Chromium" ? browser : [];
    if (!passed.includes(id)) {
      throw new Error(id + " has no passing " + layer + " test. Restore the scenario or correct its ID in docs/prd.md.");
    }
    checked.add(id);
  }
  return checked.size;
}

export function evidence() {
  const browser = report.parse(JSON.parse(readFileSync("test-results/quality.json", "utf8")));
  if (browser.status !== "passed" || browser.cases.some((c) => c.status !== "passed")) {
    throw new Error("Expected a complete browser run without skipped, interrupted or failed attempts.");
  }
  return checkRules(
    readFileSync("docs/prd.md", "utf8"),
    readFileSync(".node-rules.txt", "utf8").trim().split(/\r?\n/),
    browser.cases.map((c) => c.id),
  );
}
