// Phase 0 (BASE-02): summarise a Stryker mutation.json without merging categories.
// Usage: node --import tsx harness/baseline/summarize-mutation.ts reports/mutation/mutation.json
import { readFileSync } from "node:fs";

const statuses = ["Killed", "Survived", "NoCoverage", "Timeout", "RuntimeError", "CompileError", "Ignored", "Pending"] as const;
type Status = (typeof statuses)[number];
type Counts = Record<Status, number> & { total: number };

// Domain = pure rule modules covered by ARCH-01 plus save-schema; everything else in src is UI/adapters.
const domain = /^src\/(items|model|mining|expedition|save-schema)\.ts$|^src\/dungeon\/(?!renderer\.ts)[^/]+\.ts$/;

const empty = (): Counts => ({ ...Object.fromEntries(statuses.map((s) => [s, 0])), total: 0 }) as Counts;
const report = JSON.parse(readFileSync(process.argv[2] ?? "reports/mutation/mutation.json", "utf8")) as {
  files: Record<string, { mutants: { status: string }[] }>;
};

const byFile: Record<string, Counts> = {};
const groups = { domain: empty(), ui: empty() };
const unknown = new Set<string>();
for (const [path, file] of Object.entries(report.files)) {
  const name = path.replaceAll("\\", "/").replace(/^.*?(src\/)/, "$1");
  const counts = (byFile[name] = empty());
  for (const { status } of file.mutants) {
    if (!(statuses as readonly string[]).includes(status)) { unknown.add(status); continue; }
    for (const target of [counts, domain.test(name) ? groups.domain : groups.ui]) {
      target[status as Status]++;
      target.total++;
    }
  }
}

// Score as Stryker defines it: detected / valid, where detected = Killed + Timeout and
// valid excludes CompileError, RuntimeError and Ignored. Timeout is reported separately as well.
const score = (c: Counts) => {
  const valid = c.Killed + c.Timeout + c.Survived + c.NoCoverage;
  return {
    mutationScore: valid ? +(100 * (c.Killed + c.Timeout) / valid).toFixed(2) : null,
    killedOnlyScore: valid ? +(100 * c.Killed / valid).toFixed(2) : null,
    coveredScore: c.Killed + c.Timeout + c.Survived
      ? +(100 * (c.Killed + c.Timeout) / (c.Killed + c.Timeout + c.Survived)).toFixed(2) : null,
  };
};

console.log(JSON.stringify({
  groups: Object.fromEntries(Object.entries(groups).map(([k, c]) => [k, { ...c, ...score(c) }])),
  files: Object.fromEntries(Object.entries(byFile).sort().map(([k, c]) => [k, { ...c, ...score(c), domain: domain.test(k) }])),
  unknownStatuses: [...unknown],
}, null, 2));
