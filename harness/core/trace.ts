// Traceability (core): rule → obligation → test cases per level → status. Coverage of obligations is
// reported, never "completeness": the interaction matrix and gaps travel with it (R3-08).
export type Status = "pass" | "fail" | "skip" | "todo" | "cancelled" | "not run";

export interface TraceInput {
  rules: { id: string; level: string; obligations: string[] }[];
  obligations: { id: string; rule: string }[];
  cases: { id: string; rule: string; obligation?: string; level: string }[];
  /** Test name → statuses observed (from event logs of every level, including L3). */
  results: Map<string, Status[]>;
}

export interface TraceRow {
  rule: string;
  obligation: string | null;
  cases: { id: string; level: string; status: Status }[];
  closed: boolean;
}

const statusOf = (results: TraceInput["results"], name: string): Status => {
  const s = results.get(name);
  if (!s?.length) return "not run";
  return s.every((x) => x === "pass") ? "pass" : (s.find((x) => x !== "pass") ?? "fail");
};

export function buildTrace(t: TraceInput): { rows: TraceRow[]; developer: Map<string, { name: string; status: Status }[]>; open: string[] } {
  const rows: TraceRow[] = [];
  for (const r of t.rules) {
    for (const o of r.obligations) {
      const cases = t.cases.filter((c) => c.obligation === o).map((c) => ({ id: c.id, level: c.level, status: statusOf(t.results, c.id) }));
      rows.push({ rule: r.id, obligation: o, cases, closed: cases.length > 0 && cases.every((c) => c.status === "pass") });
    }
    const unbound = t.cases.filter((c) => c.rule === r.id && !c.obligation);
    if (unbound.length) rows.push({ rule: r.id, obligation: null, cases: unbound.map((c) => ({ id: c.id, level: c.level, status: statusOf(t.results, c.id) })), closed: false });
  }
  // L3 (developer) tests are matched by rule prefix only; they never close an obligation.
  const managed = new Set(t.cases.map((c) => c.id));
  const developer = new Map<string, { name: string; status: Status }[]>();
  for (const r of t.rules) {
    developer.set(r.id, [...t.results.keys()].filter((n) => n.startsWith(r.id + " · ") && !managed.has(n)).sort().map((name) => ({ name, status: statusOf(t.results, name) })));
  }
  const open = rows.filter((r) => r.obligation && !r.closed).map((r) => r.obligation!);
  return { rows, developer, open };
}
