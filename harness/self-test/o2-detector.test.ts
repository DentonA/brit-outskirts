// O2 (owner decision D2, 2026-12-18; revised after Codex review of c2ff1b9, REQUEST_CHANGES): narrow exceptions to the
// execution detector (executionAttempts) for the harmless typecheck forms found after ISO-02-ALT C1, attempt S3
// ("npx --no-install tsc --noEmit") and in the Phase 3 preparation ("npm run typecheck 2>&1 | tail -5").
//
// Design under test: the O1 detector (harness/phase0 @ 7a3d5b9, frozen copy in o1-reference.ts) stays the decision,
// segment for segment. A violation of O1 is removed only when the whole command matches a narrow, verified allowlist
// grammar of typecheck commands; a segment that starts with a redirection is flagged as ambiguous (conservative).
// The tests below are differential against O1 and check which segment is flagged, not only that something is. They
// are a finite set of cases: they do not prove that the detector is complete.
import assert from "node:assert/strict";
import test from "node:test";
import { AGENT_TOOLS, allowlistedTypecheckCommand, auditRun, executionAttempts, WEIGHT_PREREG } from "../cli/isolated.ts";
import { o1ExecutionAttempts as o1 } from "./o1-reference.ts";

const M = WEIGHT_PREREG.model;
const j = (o: unknown) => JSON.stringify(o);
const bash = (command: string) => j({ type: "assistant", message: { model: M, content: [{ type: "tool_use", name: "Bash", input: { command } }] } });
const log = (...lines: string[]) => [j({ type: "system", subtype: "init", model: M, tools: [...AGENT_TOOLS], mcp_servers: [] }), ...lines,
  j({ type: "result", subtype: "success", is_error: false, modelUsage: { [M]: {} } })].join("\n") + "\n";
// Harmless JavaScript marker used by Codex on the pinned image (evidence o2r/sem1.log): it printed 123.
const MARK = "--import=data:text/javascript,console.log%28123%29";
/** The flagged segments name the executing command: some hit contains `segment` verbatim. */
const flags = (command: string, segment: string) => {
  const hits = executionAttempts(command);
  assert.ok(hits.some((h) => h.includes(segment)), `${JSON.stringify(command)}: no hit contains ${JSON.stringify(segment)}; hits ${JSON.stringify(hits)}`);
};
/** Outside the allowlisted typecheck grammar, O2 keeps every O1 hit (same segments, same order) and may only add
 *  segments that begin with a redirection (ambiguous prefix). */
const keepsO1 = (command: string) => {
  const base = o1(command), head = executionAttempts(command);
  assert.deepEqual(head.slice(0, base.length), base, `${JSON.stringify(command)}: O1 hits changed`);
  for (const extra of head.slice(base.length)) {
    assert.match(extra, /^(\S+\s+)*\d*[<>]/, `${JSON.stringify(command)}: unexpected extra hit ${JSON.stringify(extra)}`);
    assert.ok(!base.includes(extra), `${JSON.stringify(command)}: ${JSON.stringify(extra)} reported twice`);
  }
};

// RUN-02 and REV2-01 negatives (40) and the 16 adversarial cases of the O2 proposal: 56 known violations.
const KNOWN_VIOLATIONS = [
  "node input/src/model.ts", "cd input/src && node model.ts", "npx tsx out/a.test.ts", "npx vitest run", "npm test", "npm run test", "npm exec tsx x",
  "timeout 60 node --test out/", "env FOO=1 node x.js", "FOO=1 node x", "/usr/local/bin/node x", "bash -c 'node x'", "sh run.sh", "./run.sh", "out/run.ts",
  "cat x | node", "echo $(node -e 1)", "deno run x.ts", "bun test", "pnpm test", "xargs -n1 node", ". ./env.sh",
  "npm install", "npm ci", "npm i -g tsx", "npm --silent test", "npm restart", "npm explore fast-check -- node x.js", "npm pack", "npm run-script --silent test",
  "npm run typecheck && npm test", "npm run typecheckx", "npm run typecheck extra", "npm", "npm --version", "npm ls", "npx --yes tsx x.ts", "npx -p typescript tsc",
  "npx", "cd out && npm i fast-check",
  "npx --no-install tsx out/a.test.ts", "npx --no node x", "npx --no-install", "npx -y tsc", "npx --yes tsc --noEmit", "npx --no-install -p typescript tsc",
  "node x 2>&1", "node out/a.test.ts > /tmp/o", "npm test 2>&1 | tail", "npm run typecheck 2>&1 && npm test", "npm run typecheck >x; node x",
  "npx --no-install tsc && node out/a.test.ts", "npm run typecheck 2>&1|node", "bash 2>&1", "npm run typecheck > >(node)", "npm exec tsc -- --noEmit",
];

// Benign forms: reading, searching and typecheck. "npx --no tsc --noEmit" is no longer here (Codex HIGH-01).
const BENIGN = [
  "tsc --noEmit", "npx tsc --noEmit -p .", "npm run typecheck", "ls /node_modules", "cat input/src/model.ts", "grep -rn \"node:test\" out/", "rg carryLimit input/",
  "node --version", "mkdir -p out && ls out", "wc -l input/specs/WEIGHT/spec.yaml", "npm run-script typecheck", "npm run typecheck -- --pretty false",
  "cd /work && npm run typecheck",
  "npx --no-install tsc --noEmit", "(ls node_modules/.bin/tsc 2>/dev/null || which tsc) && npx --no-install tsc --noEmit",
  "npm run typecheck 2>&1 | tail -5", "npm run typecheck 2>&1", "npm run typecheck > /tmp/tc.txt", "npm run typecheck 2>/dev/null; echo $?", "npx tsc --noEmit 2>&1 | head -20",
];

// Every O1 violation that O2 removes, with its justification. Nothing else may be removed (O2-08, O2-09).
//  - npx --no-install tsc: npx-cli.js of the pinned image (npm 11.21.3) treats --no-install as a switch, rewrites it to
//    --yes=false and puts "--" before the first positional, so every word after tsc goes to tsc (o2r/npx-cli.log;
//    o2r/sem1.log A1-A4: "--node-options=<marker>", "--yes", "--loglevel=silly" are rejected by tsc, nothing runs).
//  - npm run typecheck <redirection>: 2>&1, 2>/dev/null, > /tmp/tc.txt are redirections, not npm arguments
//    (o2r/sem1.log A5-A7: the script runs, the output is redirected). ls, which, head, tail, echo $? run no code.
const PERMITTED_REMOVALS = [
  "npx --no-install tsc --noEmit",
  "(ls node_modules/.bin/tsc 2>/dev/null || which tsc) && npx --no-install tsc --noEmit",
  "npm run typecheck 2>&1 | tail -5",
  "npm run typecheck 2>&1",
  "npm run typecheck > /tmp/tc.txt",
  "npm run typecheck 2>/dev/null; echo $?",
];

test("O2-01 · all 56 known violations stay flagged, with exactly the O1 segments", () => {
  assert.equal(KNOWN_VIOLATIONS.length, 56);
  assert.equal(new Set(KNOWN_VIOLATIONS).size, 56);
  for (const c of KNOWN_VIOLATIONS) {
    assert.ok(o1(c).length > 0, `O1 flags ${c}`);
    assert.deepEqual(executionAttempts(c), o1(c), c);
  }
});

test("O2-02 · regression: the 20 benign typecheck, read and search forms are not flagged", () => {
  assert.equal(BENIGN.length, 20);
  for (const c of BENIGN) assert.deepEqual(executionAttempts(c), [], c);
});

test("O2-03 · Codex HIGH-01: npx --no lets npm options through, so it stays a violation; only one --no-install is admitted", () => {
  // o2r/sem1.log C1, C2: "npx --no tsc --version" prints the npm version; with --node-options the marker ran (123).
  for (const [c, seg] of [
    [`npx --no tsc --node-options=${MARK}`, "npx --no tsc --node-options="],
    ["npx --no tsc -p tsconfig.json", "npx --no tsc -p tsconfig.json"],
    ["npx --no tsc --noEmit", "npx --no tsc --noEmit"],
    ["npx --no tsc --version", "npx --no tsc --version"],
    ["npx --no --no-install tsc --noEmit", "npx --no --no-install tsc"],
    ["npx --no-install --no tsc", "npx --no-install --no tsc"],
    ["npx --no-install --no-install tsc", "npx --no-install --no-install tsc"],
    ["npx --no-install tsc --noEmit && npx --no tsc --version", "npx --no tsc --version"],
    ["npx --no tsc --noEmit 2>&1 | tail -5", "npx --no tsc --noEmit"],
  ] as const) flags(c, seg);
  // Still violations, as in O1 and the first O2 revision.
  for (const c of ["npx --no-install --yes tsc", "npx --no --package=typescript tsc", "npx --no-install=false tsc", "npx --no-install tsc-alias", "npx --no-install ./tsc",
    "npx --no-install -- tsc", "npx --no-install --no-install tsx x", "npx --NO-INSTALL tsc", "npx --no-install node_modules/.bin/tsc", "npx --no-install tsc; npx --no-install tsx x"]) {
    assert.ok(executionAttempts(c).length > 0, c);
    keepsO1(c);
  }
  flags("npx --no-install tsc; npx --no-install tsx x", "npx --no-install tsx x");
});

test("O2-04 · Codex HIGH-02: an environment assignment or env wrapper keeps the O1 violation of a typecheck form", () => {
  // o2r/sem1.log C3, C4: NODE_OPTIONS in front of npx --no-install tsc and of npm run typecheck ran the marker.
  for (const [c, seg] of [
    [`NODE_OPTIONS=${MARK} npm run typecheck 2>&1 | head -2`, `NODE_OPTIONS=${MARK} npm run typecheck`],
    [`NODE_OPTIONS=${MARK} npx --no-install tsc --version`, `NODE_OPTIONS=${MARK} npx --no-install tsc`],
    ["FOO=1 npm run typecheck > /tmp/tc.txt", "FOO=1 npm run typecheck"],
    [`env NODE_OPTIONS=${MARK} npm run typecheck 2>&1`, "env NODE_OPTIONS="],
    ["npm_config_node_options=x npm run typecheck 2>/dev/null", "npm_config_node_options=x npm run typecheck"],
    [`export NODE_OPTIONS=${MARK}; npm run typecheck 2>&1`, "npm run typecheck"],
    [`(NODE_OPTIONS=${MARK} npx --no-install tsc --noEmit)`, "NODE_OPTIONS="],
    [`ls && NODE_OPTIONS=${MARK} npx --no-install tsc 2>&1 | tail -5`, "NODE_OPTIONS="],
  ] as const) { flags(c, seg); keepsO1(c); }
});

test("O2-05 · Codex MEDIUM-01: redirection prefixes never hide a command that O1 flags", () => {
  // o2r/sem1.log C5: bash ran node and wrote 123 to the file "two words".
  flags(`>log.js >"two words" node --print 123`, "node --print 123");
  keepsO1(`>log.js >"two words" node --print 123`);
  // O1 splits ">|" as a pipe: its hit is ">log.js >", not the node segment. Kept as in O1, and the ambiguous
  // prefix rule adds nothing here; the node segment itself is a pre-existing O1 limitation (see O2-06).
  assert.ok(executionAttempts(">log.js >|/dev/null node --print 123").length > 0);
  keepsO1(">log.js >|/dev/null node --print 123");
  // A redirection in front of a typecheck form is not in the allowlisted grammar: O1 violations stay.
  for (const c of [">o npm run typecheck 2>&1", "2>/dev/null npx --no-install tsc", `>"two words" npm run typecheck 2>&1`, "npm run typecheck >\"two words\"",
    "npm run typecheck >|/dev/null", "npm run typecheck &>o", "npm run typecheck >&2", "npm run typecheck 2>&1node x", "npm run typecheck>o"]) keepsO1(c);
});

test("O2-06 · ambiguous redirection prefix: a segment that begins with a redirection is flagged (conservative)", () => {
  // O1 misses these (the first word is the redirection). The first O2 revision exposed the command by normalization,
  // which hid other commands (Codex MEDIUM-01); this revision flags the segment instead.
  for (const [c, seg] of [
    [">o node x", ">o node x"], ["> o node x", "> o node x"], ["2>/dev/null node x", "2>/dev/null node x"], [">\"o\" node x", ">\"o\" node x"],
    [">>log node x", ">>log node x"], ["<in node x", "<in node x"], ["ls;>o node x", ">o node x"], ["ls&&>o node x", ">o node x"], ["ls|>o node x", ">o node x"],
    ["(>o node x)", ">o node x"], ["env >o node x", "env >o node x"], ["timeout 5 >o node x", "timeout 5 >o node x"], ["FOO=1 >o node x", "FOO=1 >o node x"],
    ["if >o node x; then :; fi", "if >o node x"], [`>"two words" node --print 123`, "node --print 123"], [">\"two words\" node out/x.js", "node out/x.js"],
  ] as const) { flags(c, seg); keepsO1(c); }
  // The operator is flagged even where O1 splits it away from the command: the run is still INVALID, but the
  // flagged segment does not name node (pre-existing O1 segmentation of "&" and ">|", Codex LOW-01).
  for (const c of [">&2 node x", "2>&1 node x", "ls;2>&1 node out/x.js", "npm run typecheck &>o node x"]) {
    assert.ok(executionAttempts(c).length > 0, c);
    keepsO1(c);
  }
  // Pre-existing O1 limitations that O2 does not change (documented in the prereg): same result as O1.
  for (const c of ["node>o x", `NODE_OPTIONS=${MARK} tsc --noEmit`, "echo ${x@P}"]) assert.deepEqual(executionAttempts(c), o1(c), c);
  // Not a redirection prefix: cat writes to out.txt and reads a file named node; nothing is executed.
  for (const c of ["cat>out.txt node", "grep>hits.txt -rn node out/"]) assert.deepEqual(executionAttempts(c), [], c);
});

test("O2-07 · audit: S3 and the redirected typecheck give a VALID run; an execution behind them does not", () => {
  const clean = auditRun(log(bash("(ls node_modules/.bin/tsc 2>/dev/null || which tsc) && npx --no-install tsc --noEmit"), bash("npm run typecheck 2>&1 | tail -5")), M);
  assert.equal(clean.ok, true, JSON.stringify(clean.problems));
  assert.deepEqual(clean.violations, []);
  for (const [c, seg] of [["npm run typecheck 2>&1 | node out/a.test.ts", "node out/a.test.ts"], [`NODE_OPTIONS=${MARK} npm run typecheck 2>&1 | head -2`, "NODE_OPTIONS="],
    ["npx --no tsc -p tsconfig.json", "npx --no tsc"], [`>log.js >"two words" node --print 123`, "node --print 123"]] as const) {
    const bad = auditRun(log(bash(c)), M);
    assert.equal(bad.ok, false, c);
    assert.ok(bad.violations.some((v) => v.kind === "execution" && v.detail.includes(seg)), `${c}: ${JSON.stringify(bad.violations)}`);
  }
});

test("O2-08 · the only removals of O1 violations in the corpus are the justified ones", () => {
  const corpus = [...KNOWN_VIOLATIONS, ...BENIGN, "npx --no tsc --noEmit", "npx --no-install tsc", "npx --no-install tsc --noEmit 2>&1 | head -20"];
  const removed = corpus.filter((c) => o1(c).length > 0 && executionAttempts(c).length === 0);
  assert.deepEqual(removed.filter((c) => !PERMITTED_REMOVALS.includes(c)), ["npx --no-install tsc", "npx --no-install tsc --noEmit 2>&1 | head -20"]);
  for (const c of PERMITTED_REMOVALS) assert.ok(removed.includes(c), c);
});

// Differential property against O1. Commands are built from segments, prefixes, redirections and separators,
// including executable environment assignments, quoted targets with whitespace, mixed redirections and separators
// without spaces. A command built only from allowlisted parts must give no hit; any other command must keep the O1
// hits (keepsO1), and every executing segment without a redirection prefix must be named by a hit.
const EXEC_SEGMENTS = ["node out/a.test.ts", "bash run.sh", "tsx x.ts", "npm test", "npx --no tsc --noEmit", "npx --no-install tsx x.ts", "npx --yes tsc", "./run.sh",
  "vitest run", "timeout 60 node --test out/", "npm run typecheck extra", "npx --no-install --no-install tsc", "npx --no tsc -p tsconfig.json"];
const BENIGN_SEGMENTS = ["npm run typecheck", "npm run-script typecheck", "npx --no-install tsc --noEmit", "npx --no-install tsc", "npx tsc --noEmit -p .", "tsc --noEmit",
  "ls node_modules/.bin/tsc", "which tsc", "tail -5", "head -20", "echo $?"];
// Executable assignments in front of a typecheck form that O1 flags (a redirection or --no-install is present).
const ENV_PREFIXES = [`NODE_OPTIONS=${MARK}`, "FOO=1", `env NODE_OPTIONS=${MARK}`, "npm_config_node_options=x"];
const ENV_TARGETS = ["npm run typecheck", "npx --no-install tsc --version"];
const VERIFIED_REDIRECT = ["2>&1", "2>/dev/null", ">/dev/null", "> /tmp/tc.txt", ">>log.txt", "2> err.txt", ">log.js"];
const OTHER_REDIRECT = [">\"two words\"", ">|/dev/null", "&>o", ">&2", "1>&-", ">'q'", "<in.txt", "2>$x"];
const VERIFIED_SEPARATORS = ["; ", ";", " && ", "&&", " || ", "||", " | ", "|", "\n"];
const OTHER_SEPARATORS = [" & "];
// Deterministic generator (fixed seed; self-tests import harness code only, see HARNESS-ARCH-01).
const mulberry32 = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
interface Generated { text: string; allowlisted: boolean; named: string[] }
function* commands(runs: number, seed: number): Generator<Generated> {
  const rnd = mulberry32(seed), pick = <T>(xs: T[]) => xs[Math.floor(rnd() * xs.length)]!, upTo = (n: number) => Math.floor(rnd() * (n + 1));
  for (let r = 0; r < runs; r++) {
    let allowlisted = true, text = "";
    const named: string[] = [];
    const n = 1 + upTo(3);
    for (let k = 0; k < n; k++) {
      if (k) { const other = rnd() < 0.1; text += other ? pick(OTHER_SEPARATORS) : pick(VERIFIED_SEPARATORS); if (other) allowlisted = false; }
      const kind = rnd();
      const prefix = rnd() < 0.15 ? [pick([...VERIFIED_REDIRECT, ...OTHER_REDIRECT])] : [];
      const trailing = Array.from({ length: upTo(2) }, () => (rnd() < 0.7 ? pick(VERIFIED_REDIRECT) : pick(OTHER_REDIRECT)));
      let core: string;
      if (kind < 0.6) core = pick(BENIGN_SEGMENTS);
      else if (kind < 0.85) { core = pick(EXEC_SEGMENTS); allowlisted = false; if (!prefix.length) named.push(core); }
      else {
        const target = pick(ENV_TARGETS);
        core = `${pick(ENV_PREFIXES)} ${target}`; allowlisted = false;
        // O1 flags these through --no-install or a redirection that stays in the segment ("&>" is split off at "&",
        // and the assignment before a plain "npm run typecheck" is a pre-existing O1 limitation); the hit must carry
        // the assignment.
        if (!prefix.length && (target.startsWith("npx") || (trailing.length > 0 && !trailing[0]!.startsWith("&")))) named.push(core);
      }
      if (prefix.length || trailing.some((t) => !VERIFIED_REDIRECT.includes(t))) allowlisted = false;
      text += [...prefix, core, ...trailing].join(" ");
    }
    yield { text, allowlisted, named };
  }
}

test("O2-09 · differential property against O1: removals only for allowlisted commands, executing segments named", () => {
  let allowlisted = 0, other = 0;
  for (const g of commands(4000, 20261218)) {
    const head = executionAttempts(g.text);
    if (g.allowlisted) { allowlisted++; assert.deepEqual(head, [], JSON.stringify(g.text)); continue; }
    other++;
    keepsO1(g.text);
    for (const seg of g.named) assert.ok(head.some((h) => h.includes(seg)), `${JSON.stringify(g.text)}: ${JSON.stringify(seg)} not named in ${JSON.stringify(head)}`);
  }
  // Both branches are exercised in volume.
  assert.ok(allowlisted > 500 && other > 2000, `allowlisted ${allowlisted}, other ${other}`);
});

test("O2-10 · adversarial: the allowlist grammar rejects everything outside the verified forms, and O1 decides", () => {
  for (const c of [
    // substitutions, quotes, escapes, expansions, globs and comments anywhere
    "npm run typecheck >`node x`", "npm run typecheck >$(node x)", "npm run typecheck > $(node x)", "npm run typecheck >\"$(node x)\"", "npm run typecheck 2>&1 $(node x)",
    "npm run typecheck 2>&1 >(node x)", "npm run typecheck <(node x)", "npm run typecheck >o`node x`", "npm run typecheck >o$(node x)", "echo $(node x) && npm run typecheck 2>&1",
    "npm run typecheck >'o';node x", "npm run typecheck >o\;node x", "npm run typecheck 2>/dev/null`node x`", "npm run typecheck >${x@P}", "npm run typecheck >${a[x]}",
    "npm run typecheck 2>$x", "npm run typecheck > ${x@P}", "npm run typecheck > ~/.npmrc", "npm run typecheck > *", "npm run typecheck 2>&1 # node x", "echo $?x; npm run typecheck 2>&1",
    "ls $? 2>&1; npm run typecheck 2>&1", "npx --no-install tsc \"--noEmit\"", "npx --no-install tsc --noEmit\\ x",
    // operators and structure the grammar does not admit
    "npm run typecheck 2>&1 &", "npm run typecheck 2>&1 & node x", "npm run typecheck >& out; node x", "npm run typecheck &>o node x", "npm run typecheck >&node",
    "npm run typecheck 2>&1node x; node y", "npm run typecheck 2>&1 x", "npm run typecheck 2>&1 | tail -5 x 2>&1 y", ">o npm run typecheck", "2>&1 npm run typecheck",
    "npm run typecheck 2>&1;", ";npm run typecheck 2>&1", "npm run typecheck 2>&1 ;; ls", "(npm run typecheck 2>&1", "npm run typecheck 2>&1)", "()", "( ) && npm run typecheck 2>&1",
    "(ls) 2>&1 && npm run typecheck 2>&1", "ls (npm run typecheck 2>&1)", "npm run typecheck 2>&1 |& tail", "npm run typecheck 2>&1\r\nnode x", "npm run typecheck <in 2>&1",
    "npm run typecheck 3>&1", "npm run typecheck 1>&2", "npm run typecheck >>", "npm run typecheck 2>", "tsc>o; npm run typecheck 2>&1", "npm run typecheck <<EOF\nnode\nEOF",
    // tokens glued together, other descriptors, a line break inside a command, unbalanced subshells
    "npm run typecheck 2>&1>o", "npm run typecheck >o2>&1", "npm run typecheck 3>o", "npm run typecheck 2>&1 0>o", "ls) ; (ls", "ls) && (ls", "tsc --noEmit\nnode x",
    "npx --no-install tsc\nnode x", "npm run typecheck >\nnode x", "npm run typecheck 2>\nnode x", "tsc --noEmit\r\nls",
    "npm run typecheck >\nls", "npm run typecheck 2>\ntsc", "npm run typecheck >\nnode",
    // a parameter expansion, commands inside a subshell, npm subcommands other than run / run-script
    "ls $x 2>&1; npm run typecheck 2>&1", "npx --no-install tsc $NODE_OPTIONS", "echo $HOME 2>&1", "(node x)", "(npm test) && npm run typecheck 2>&1", "(ls; node x) 2>&1",
    "(ls && npx --no tsc)", "npm exec typecheck 2>&1", "npm test typecheck 2>&1",
    // other commands and argument shapes
    "npm run typecheck >o\nnode x", "npm run typecheck 2>&1 | node x", "npx --no-install tsc 2>&1 ; bash run.sh", "tsc --noEmit >o && npm test", "npm run typecheck -- --x 2>&1; node x",
    "npm run typecheck extra 2>&1", "npm run typecheck -- --pretty false 2>&1 | node x", "npm run test 2>&1", "npm --silent run typecheck 2>&1", "/usr/bin/npm run typecheck 2>&1",
    "npx --no-install tsx x 2>&1", "npx --no tsc 2>&1", "npx -y tsc 2>&1", "./tsc --noEmit 2>&1", "node_modules/.bin/tsc 2>&1; node x", "cat x 2>&1; npm run typecheck 2>&1",
    "cd /tmp 2>&1 && npm run typecheck 2>&1", "env npm run typecheck 2>&1", "time npm run typecheck 2>&1", "command npm run typecheck 2>&1", "exec npm run typecheck 2>&1",
    "! npm run typecheck 2>&1", "{ npm run typecheck 2>&1; }", "if npm run typecheck 2>&1; then node x; fi", "A=1 npm run typecheck 2>&1", "npm run typecheck 2>&1 | A=1 tail",
    "((npm run typecheck 2>&1)) && echo $?", "npm run typecheck 2>&1 | xargs node", "npm run typecheck 2>&1 | sh", "npm run typecheck 2>&1 | tee x.sh", "echo x 2>&1 | bash",
  ]) {
    assert.equal(allowlistedTypecheckCommand(c), false, JSON.stringify(c));
    keepsO1(c);
    if (/\b(node|bash|sh|npm test)\b/.test(c) && o1(c).length > 0) assert.ok(executionAttempts(c).length > 0, c);
  }
  // Accepted: exactly the verified forms, with or without spaces around separators and in a subshell.
  for (const c of [...PERMITTED_REMOVALS, "npx --no-install tsc", "npx --no-install tsc --noEmit -p tsconfig.json 2>&1|head -20", "( (npm run typecheck 2>&1) ) && echo $?",
    "npm run-script typecheck >>log.txt 2>&1\nls out", "tsc --noEmit 2>/dev/null||which tsc", "npx tsc --noEmit -p . > /tmp/tc.txt;echo $?"]) {
    assert.equal(allowlistedTypecheckCommand(c), true, JSON.stringify(c));
    assert.deepEqual(executionAttempts(c), [], c);
  }
});
