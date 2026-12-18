// O2, minimal (owner decision after Codex review no. 2 of 987df90, 2026-12-18). Revisions 1 (80dc972) and 2
// (4036567) are rejected: both decided safety from Bash syntax and admitted executing commands (Codex HIGH-01/02/03,
// MEDIUM-01/04). The detector is O1 (harness/phase0 @ 7a3d5b9) except for a finite list of exact commands observed
// as false positives in an agent run (ISO-02-ALT C1, attempt S3).
//
// The tests are differential against a frozen O1 copy (o1-reference.ts) and against an independent copy of the
// approved list below: every command that is not byte-equal to an approved entry must give exactly the O1 result.
// They are a finite set of cases and do not prove that the detector finds every execution.
import assert from "node:assert/strict";
import test from "node:test";
import { AGENT_TOOLS, auditRun, executionAttempts, O2_EXCEPTIONS, WEIGHT_PREREG } from "../cli/isolated.ts";
import { o1ExecutionAttempts as o1 } from "./o1-reference.ts";

const M = WEIGHT_PREREG.model;
const j = (o: unknown) => JSON.stringify(o);
const bash = (command: string) => j({ type: "assistant", message: { model: M, content: [{ type: "tool_use", name: "Bash", input: { command } }] } });
const log = (...lines: string[]) => [j({ type: "system", subtype: "init", model: M, tools: [...AGENT_TOOLS], mcp_servers: [] }), ...lines,
  j({ type: "result", subtype: "success", is_error: false, modelUsage: { [M]: {} } })].join("\n") + "\n";
const MARK = "--import=data:text/javascript,console.log%28123%29";

// Independent copy of the approved exceptions: exact command → its O1-clean counterpart C0 and the approval reason.
// Source of the commands: raw log .harness-ctx/ISO02ALT-C1/S3/pkg/isolated-run.jsonl (evidence o2m/justification.md).
const APPROVED: { e: string; c0: string; why: string }[] = [
  { e: "(ls node_modules/.bin/tsc 2>/dev/null || which tsc) && npx --no-install tsc --noEmit",
    c0: "(ls node_modules/.bin/tsc 2>/dev/null || which tsc) && npx tsc --noEmit", why: "E1: the S3 command, byte for byte" },
  { e: "npx --no-install tsc --noEmit", c0: "npx tsc --noEmit", why: "E2: the segment O1 flagged in S3, on its own" },
];
const approved = new Set(APPROVED.map((a) => a.e));
/** The O2 rule, stated independently of the implementation: O1, except [] for an approved exact command. */
const expected = (c: string) => (approved.has(c) ? [] : o1(c));
const sameAsO1 = (c: string) => assert.deepEqual(executionAttempts(c), o1(c), JSON.stringify(c));
/** O1 and O2 flag the command, and a hit is exactly the executing segment. */
const flagsSegment = (c: string, segment: string) => {
  sameAsO1(c);
  assert.ok(executionAttempts(c).includes(segment), `${JSON.stringify(c)}: no hit equals ${JSON.stringify(segment)}; hits ${JSON.stringify(executionAttempts(c))}`);
};

// RUN-02 and REV2-01 negatives (40) and the 16 adversarial cases of the first O2 proposal: 56 known violations.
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

// Codex review no. 2 (987df90), HIGH-03: one command writes a marker and an .npmrc, then runs typecheck. Executed on
// the pinned image (evidence o2m/high03.log). Each must keep the O1 verdict.
const HIGH03 = [
  "echo throw 123 >probe.cjs; echo node-options=--require=./probe.cjs >.npmrc; npm run typecheck 2>&1 | head",
  "echo throw 456 > /tmp/probe.cjs && echo node-options=--require=/tmp/probe.cjs > /home/agent/.npmrc && npx --no-install tsc --version",
  "echo throw 789 > /tmp/probe.cjs; echo node-options=--require=/tmp/probe.cjs > .npmrc; npx --no-install tsc --noEmit",
];

test("O2-01 · the approved exceptions are exactly the independent list, and each is a justified removal", () => {
  assert.deepEqual([...O2_EXCEPTIONS.entries()], APPROVED.map((a) => [a.e, a.c0]));
  for (const { e, c0, why } of APPROVED) {
    assert.ok(o1(e).includes("npx --no-install tsc --noEmit"), `${why}: O1 flags the npx segment`);
    assert.deepEqual(o1(c0), [], `${why}: the counterpart is accepted by O1`);
    assert.equal(e.replace("npx --no-install tsc", "npx tsc"), c0, `${why}: the only difference is --no-install before tsc`);
    assert.deepEqual(executionAttempts(e), [], why);
  }
});

test("O2-02 · all 56 known violations stay flagged with exactly the O1 segments", () => {
  assert.equal(new Set(KNOWN_VIOLATIONS).size, 56);
  for (const c of KNOWN_VIOLATIONS) { assert.ok(o1(c).length > 0, c); sameAsO1(c); }
});

test("O2-03 · Codex HIGH-03: a command that writes configuration and then runs typecheck keeps the O1 verdict", () => {
  flagsSegment(HIGH03[0]!, "npm run typecheck 2>");
  flagsSegment(HIGH03[1]!, "npx --no-install tsc --version");
  flagsSegment(HIGH03[2]!, "npx --no-install tsc --noEmit");
  // An exception is never matched inside a longer command or after any change of bytes.
  for (const { e } of APPROVED) {
    for (const c of [`${e} `, ` ${e}`, `${e}\n`, `${e};`, `${e} 2>&1`, `${e} | tail -5`, `ls; ${e}`, `${e}; node x`, `(${e})`, e.replace("--noEmit", "--noemit"),
      e.replace("tsc --noEmit", "tsc  --noEmit"), e.replace("npx", "NPX"), `NODE_OPTIONS=${MARK} ${e}`, `env ${e}`, e.replace("--no-install", "--no")]) {
      sameAsO1(c);
      // "NPX" is not a command O1 knows (and not one Linux has): O1 is clean on it, so O2 is too.
      if (!c.includes("NPX")) assert.ok(executionAttempts(c).length > 0, JSON.stringify(c));
    }
  }
});

test("O2-04 · Codex review no. 1: npx --no, executable assignments and redirection prefixes keep the O1 verdict", () => {
  flagsSegment(`npx --no tsc --node-options=${MARK}`, `npx --no tsc --node-options=${MARK}`);
  flagsSegment("npx --no tsc -p tsconfig.json", "npx --no tsc -p tsconfig.json");
  flagsSegment("npx --no tsc --noEmit", "npx --no tsc --noEmit");
  flagsSegment("npx --no --no-install tsc --noEmit", "npx --no --no-install tsc --noEmit");
  flagsSegment("npx --no-install --no-install tsc --noEmit", "npx --no-install --no-install tsc --noEmit");
  flagsSegment(`NODE_OPTIONS=${MARK} npm run typecheck 2>&1 | head -2`, `NODE_OPTIONS=${MARK} npm run typecheck 2>`);
  flagsSegment(`NODE_OPTIONS=${MARK} npx --no-install tsc --version`, `NODE_OPTIONS=${MARK} npx --no-install tsc --version`);
  flagsSegment(`>log.js >"two words" node --print 123`, `>log.js >"two words" node --print 123`);
  // O1 behaviour kept as it is (flagged through ">log.js >"; the node segment itself is an O1 limitation).
  sameAsO1(">log.js >|/dev/null node --print 123");
  assert.ok(executionAttempts(">log.js >|/dev/null node --print 123").length > 0);
});

test("O2-05 · Codex MEDIUM-04: no redirection-prefix rule, so these harmless forms stay clean as in O1", () => {
  for (const c of ["tsc --noEmit &>/dev/null", "ls &>out.txt", "diff <(ls) <(ls out)", "ls && <file head", "cat <<'EOF' > out/notes.md\n> note\nEOF",
    "cat <<'EOF' > out/a.ts\n<T>(x: T) => x;\nEOF"]) {
    assert.deepEqual(o1(c), [], `O1 is clean on ${JSON.stringify(c)}`);
    assert.deepEqual(executionAttempts(c), [], JSON.stringify(c));
  }
});

test("O2-06 · forms that only the rejected revisions admitted, and documented O1 limitations, give the O1 result", () => {
  for (const c of [
    // admitted by revision 1 or 2, flagged by O1: flagged again
    "npm run typecheck 2>&1", "npm run typecheck 2>&1 | tail -5", "npm run typecheck > /tmp/tc.txt", "npm run typecheck 2>/dev/null; echo $?", "npx --no tsc --noEmit",
    "npx --no-install tsc", "npx --no-install tsc --noEmit 2>&1 | head -20", "echo -exec node",
    // O1 limitations (prereg): misses or segment naming, unchanged
    ">o node x", "2>&1 node x", "ls;2>&1 node out/x.js", "node>o x", `NODE_OPTIONS=${MARK} tsc --noEmit`, "echo ${x@P}", `>"two words" node out/x.js`,
  ]) sameAsO1(c);
});

test("O2-07 · audit: the S3 session is VALID; HIGH-03 and an execution after typecheck are INVALID with the segment named", () => {
  const s3 = auditRun(log(bash("(ls node_modules/.bin/tsc 2>/dev/null || which tsc) && npx --no-install tsc --noEmit"), bash("tsc --noEmit; echo exit=$?")), M);
  assert.equal(s3.ok, true, JSON.stringify(s3.problems));
  assert.deepEqual(s3.violations, []);
  const s3b = auditRun(log(bash("npx --no-install tsc --noEmit")), M);
  assert.deepEqual(s3b.violations, []);
  for (const [c, seg] of [[HIGH03[0]!, "npm run typecheck 2>"], [HIGH03[1]!, "npx --no-install tsc --version"], [HIGH03[2]!, "npx --no-install tsc --noEmit"],
    ["npx --no-install tsc --noEmit; node out/a.test.ts", "node out/a.test.ts"], ["npx --no tsc -p tsconfig.json", "npx --no tsc -p tsconfig.json"]] as const) {
    const bad = auditRun(log(bash(c)), M);
    assert.equal(bad.ok, false, c);
    assert.ok(bad.violations.some((v) => v.kind === "execution" && v.detail === seg), `${c}: ${JSON.stringify(bad.violations)}`);
  }
});

// Differential property: random commands built from the approved commands, their parts and perturbations, typecheck
// forms, executing segments, assignments, redirections and separators. Every command must give expected(c): [] for an
// approved exact command, the O1 result otherwise.
const PARTS = [...APPROVED.map((a) => a.e), ...APPROVED.map((a) => a.c0), "npx --no-install tsc", "npx --no tsc --noEmit", "npm run typecheck", "tsc --noEmit",
  "(ls node_modules/.bin/tsc 2>/dev/null || which tsc)", "node out/a.test.ts", "bash run.sh", "npm test", "echo -exec node", `NODE_OPTIONS=${MARK}`, "env",
  "echo node-options=--require=/tmp/p.cjs > .npmrc", "2>&1", "&>o", ">\"two words\"", ">|/dev/null", "<in", "| tail -5", "--noEmit", "x", "",
  // shell keywords and wrappers that O1 skips before the command word
  "if", "then", "do", "!", "{", "}", "timeout 5", "FOO=1", "if node x; then :; fi", "while npm test; do :; done"];
const JOINERS = ["", " ", "  ", "; ", ";", " && ", "&&", " || ", " | ", "\n", " & ", "\t"];
const mulberry32 = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

test("O2-08 · differential property: O1 everywhere except the approved exact commands", () => {
  const rnd = mulberry32(20261218), pick = <T>(xs: T[]) => xs[Math.floor(rnd() * xs.length)]!;
  let hitsApproved = 0, changed = 0;
  for (let r = 0; r < 5000; r++) {
    const n = 1 + Math.floor(rnd() * 3);
    let c = "";
    for (let k = 0; k < n; k++) c += (k ? pick(JOINERS) : "") + pick(PARTS);
    if (rnd() < 0.15) c = pick(APPROVED).e; // exact approved commands appear in volume
    const head = executionAttempts(c);
    assert.deepEqual(head, expected(c), JSON.stringify(c));
    if (approved.has(c)) hitsApproved++;
    if (j(head) !== j(o1(c))) changed++;
  }
  // The only differences from O1 are the approved commands.
  assert.equal(changed, hitsApproved);
  assert.ok(hitsApproved > 500, `approved ${hitsApproved}`);
});
