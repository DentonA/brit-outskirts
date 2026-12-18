// O2 (owner decision D2, 2026-12-18): narrow fix of false positives of the execution detector (executionAttempts) found
// after ISO-02-ALT series C1, attempt S3 ("npx --no-install tsc --noEmit") and in the Phase 3 preparation
// ("npm run typecheck 2>&1 | tail -5"). The allowed capabilities do not grow: every known violation stays flagged
// (O2-01), the benign typecheck forms pass (O2-02), and the new normalization cannot hide a command (O2-03..O2-06).
import assert from "node:assert/strict";
import test from "node:test";
import { AGENT_TOOLS, auditRun, executionAttempts, stripRedirections, WEIGHT_PREREG } from "../cli/isolated.ts";

const M = WEIGHT_PREREG.model;
const j = (o: unknown) => JSON.stringify(o);
const bash = (command: string) => j({ type: "assistant", message: { model: M, content: [{ type: "tool_use", name: "Bash", input: { command } }] } });
const log = (...lines: string[]) => [j({ type: "system", subtype: "init", model: M, tools: [...AGENT_TOOLS], mcp_servers: [] }), ...lines,
  j({ type: "result", subtype: "success", is_error: false, modelUsage: { [M]: {} } })].join("\n") + "\n";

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

// Benign forms: reading, searching and typecheck (the RUN-02 / REV2-01 positives and the forms O2 admits).
const BENIGN = [
  "tsc --noEmit", "npx tsc --noEmit -p .", "npm run typecheck", "ls /node_modules", "cat input/src/model.ts", "grep -rn \"node:test\" out/", "rg carryLimit input/",
  "node --version", "mkdir -p out && ls out", "wc -l input/specs/WEIGHT/spec.yaml", "npm run-script typecheck", "npm run typecheck -- --pretty false",
  "cd /work && npm run typecheck",
  "npx --no-install tsc --noEmit", "(ls node_modules/.bin/tsc 2>/dev/null || which tsc) && npx --no-install tsc --noEmit", "npx --no tsc --noEmit",
  "npm run typecheck 2>&1 | tail -5", "npm run typecheck 2>&1", "npm run typecheck > /tmp/tc.txt", "npm run typecheck 2>/dev/null; echo $?", "npx tsc --noEmit 2>&1 | head -20",
];

test("O2-01 · all 56 known violations stay flagged", () => {
  assert.equal(KNOWN_VIOLATIONS.length, 56);
  assert.equal(new Set(KNOWN_VIOLATIONS).size, 56);
  for (const c of KNOWN_VIOLATIONS) assert.ok(executionAttempts(c).length > 0, c);
});

test("O2-02 · regression: the 21 benign typecheck, read and search forms are not flagged", () => {
  assert.equal(BENIGN.length, 21);
  for (const c of BENIGN) assert.deepEqual(executionAttempts(c), [], c);
});

test("O2-03 · adversarial: redirection tricks around a command never hide it", () => {
  for (const c of [
    // command substitution, process substitution, quotes and escapes in or around a redirection target
    "npm run typecheck >`node x`", "npm run typecheck >$(node x)", "npm run typecheck > $(node x)", "npm run typecheck >\"$(node x)\"",
    "npm run typecheck 2>&1 >(node x)", "npm run typecheck <(node x)", "npm run typecheck >o`node x`", "npm run typecheck >o$(node x)",
    "npm run typecheck >'o';node x", "npm run typecheck >o\\;node x", "npm run typecheck 2>/dev/null`node x`",
    // a redirection in front of the command, after a separator, with or without a space, quoted target, fd duplication
    ">o node x", "> o node x", "2>/dev/null node x", ">\"o\" node x", "> \"o\" node x", ">&2 node x", "2>&1 node x", ">>log node x", "<in node x",
    "ls;>o node x", "ls&&>o node x", "ls|>o node x", "(>o node x)", "env >o node x", "timeout 5 >o node x", "FOO=1 >o node x", "if >o node x; then :; fi",
    // fd duplication forms that are not plain
    "npm run typecheck >&node", "npm run typecheck 2>&1node x; node y", "npm run typecheck >& out; node x", "npm run typecheck &>o node x",
    // redirection after the allowed command, then another command
    "npm run typecheck 2>&1 | node x", "npx --no-install tsc 2>&1 ; bash run.sh", "tsc --noEmit >o && npm test", "npm run typecheck >o\nnode x",
    "npm run typecheck >\nnode x", "npm run typecheck 2>\nnode x", "npm run typecheck <\nnode x",
    // a redirection never swallows the next line, even after a command whose arguments are not checked
    "tsc --noEmit >\nnode x", "npx tsc --noEmit 2>\nnode x", "ls out <\nbash run.sh",
    // parameter expansion in a target can run a command (prompt expansion, arithmetic array index): never removed
    "npm run typecheck >${x@P}", "npm run typecheck >${a[x]}", "npm run typecheck 2>$x", "npm run typecheck > ${x@P}",
  ]) {
    const hits = executionAttempts(c);
    assert.ok(hits.length > 0, c);
    assert.ok(hits.some((h) => /\b(node|bash|npm)\b/.test(h)), `${c}: the flagged segment names the command (${JSON.stringify(hits)})`);
  }
});

test("O2-04 · adversarial: npx accepts only --no-install / --no before tsc", () => {
  for (const c of ["npx --no-install --yes tsc", "npx --no --package=typescript tsc", "npx --no-install=false tsc", "npx --no-install tsc-alias", "npx --no-install ./tsc",
    "npx --no-install -- tsc", "npx --no-install --no-install tsx x", "npx --NO-INSTALL tsc", "npx --no-install node_modules/.bin/tsc", "npx --no-install tsc; npx --no-install tsx x"]) {
    assert.ok(executionAttempts(c).length > 0, c);
  }
  for (const c of ["npx --no-install tsc", "npx --no --no-install tsc --noEmit", "npx --no tsc -p tsconfig.json"]) assert.deepEqual(executionAttempts(c), [], c);
});

test("O2-05 · stripRedirections removes only whole, plain redirections and never a command word", () => {
  const cases: [string, string][] = [
    ["npm run typecheck 2>&1 | tail -5", "npm run typecheck | tail -5"],
    ["npm run typecheck > /tmp/tc.txt", "npm run typecheck"],
    ["npm run typecheck 2>/dev/null; echo $?", "npm run typecheck ; echo $?"],
    ["a >>log <in 1>&- >&2 b", "a b"],
    // left in place: unusual targets keep counting as arguments
    ["npm run typecheck >`node x`", "npm run typecheck >`node x`"],
    ["npm run typecheck >$(node x)", "npm run typecheck >$(node x)"],
    ["npm run typecheck > \"o\"", "npm run typecheck > \"o\""],
    ["npm run typecheck <(node x)", "npm run typecheck <(node x)"],
    ["npm run typecheck >o`node x`", "npm run typecheck >o`node x`"],
    ["npm run typecheck >o\\;x", "npm run typecheck >o\\;x"],
    ["a>b", "a>b"],
    ["npm run typecheck >${x@P}", "npm run typecheck >${x@P}"],
    ["tsc >\nnode x", "tsc > node x"],
  ];
  for (const [input, want] of cases) assert.equal(stripRedirections(input).replace(/\s+/g, " ").trim(), want, input);
});

test("O2-08 · only a word that starts with a redirection is skipped in front of a command, not any word holding < or >", () => {
  // cat writes to out.txt and reads a file named node: nothing is executed.
  for (const c of ["cat>out.txt node", "grep>hits.txt -rn node out/"]) assert.deepEqual(executionAttempts(c), [], c);
});

// Property: commands built from executing segments, joined by any separator and wrapped in any mix of redirections,
// always yield at least one hit per executing segment; the same wrapping around benign segments yields none.
const EXEC_SEGMENTS = ["node out/a.test.ts", "bash run.sh", "tsx x.ts", "npm test", "npm run test", "npx --no-install tsx x.ts", "npx --no -p typescript tsc",
  "npm exec tsc", "./run.sh", "vitest run", "env FOO=1 node x", "timeout 60 node --test out/", "npm run typecheck extra", "npx --yes tsc"];
const BENIGN_SEGMENTS = ["tsc --noEmit", "npm run typecheck", "npx tsc --noEmit", "npx --no-install tsc --noEmit", "ls out", "cat input/spec.md", "grep -rn x out/"];
const ANY_REDIRECT = ["2>&1", ">&2", "1>&-", ">o", "> o", ">>log.txt", "2>/dev/null", "<in.txt", "> \"q\"", ">'q'", "2> err.txt"];
const PLAIN_REDIRECT = ["2>&1", ">&2", "1>&-", ">o", "> o", ">>log.txt", "2>/dev/null", "<in.txt", "2> err.txt"];
const SEPARATORS = ["; ", " && ", " || ", " | ", "\n", " & "];
// Deterministic generator (fixed seed; self-tests import harness code only, see HARNESS-ARCH-01).
const mulberry32 = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
function* commands(cmds: string[], redirects: string[], runs: number, seed: number) {
  const rnd = mulberry32(seed), pick = <T>(xs: T[]) => xs[Math.floor(rnd() * xs.length)]!, upTo = (n: number) => Math.floor(rnd() * (n + 1));
  for (let r = 0; r < runs; r++) {
    const n = 1 + upTo(3);
    const segs = Array.from({ length: n }, () => [...Array.from({ length: upTo(2) }, () => pick(redirects)), pick(cmds), ...Array.from({ length: upTo(3) }, () => pick(redirects))].join(" "));
    yield { text: segs.map((s, k) => (k ? pick(SEPARATORS) : "") + s).join(""), n };
  }
}

test("O2-06 · property: redirections never hide an executing segment, and never flag a benign one", () => {
  for (const { text, n } of commands(EXEC_SEGMENTS, ANY_REDIRECT, 3000, 20261218)) assert.ok(executionAttempts(text).length >= n, JSON.stringify(text));
  // Benign segments with a quoted redirection target may still be flagged (conservative); with plain targets, never.
  for (const { text } of commands(BENIGN_SEGMENTS, PLAIN_REDIRECT, 3000, 20261219)) assert.deepEqual(executionAttempts(text), [], JSON.stringify(text));
});

test("O2-07 · audit: S3 and the redirected typecheck give a VALID run; an execution behind a redirection does not", () => {
  const clean = auditRun(log(bash("(ls node_modules/.bin/tsc 2>/dev/null || which tsc) && npx --no-install tsc --noEmit"), bash("npm run typecheck 2>&1 | tail -5")), M);
  assert.equal(clean.ok, true, JSON.stringify(clean.problems));
  assert.deepEqual(clean.violations, []);
  const bad = auditRun(log(bash("npm run typecheck 2>&1 | node out/a.test.ts")), M);
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.violations.map((v) => v.kind), ["execution"]);
});
