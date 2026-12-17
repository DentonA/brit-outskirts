// ISO-02-ALT layer D: proxy log, per request (owner, 2026-12-17). Aggregate counters prove nothing; "opening
// connection" is an attempt, i.e. the request was let through. Each request must have exactly one outcome;
// refused disallowed requests are fine, let-through ones are not; ambiguous or incomplete logs never PASS.
// Fixtures: the real proxy log of one catalogue run before the DEF-ALT-01 fix (stale container) and after it.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { readFileSync } from "node:fs";
import { aVisibleInLog, canaryHits, isAllowed, parseProxyLog, parseSamples, proxyVerdict } from "../core/observe.ts";

let t = 0;
const ts = () => `Dec 17 10:00:${String(t++ % 60).padStart(2, "0")}.000 [1]: `;
const L = {
  conn: (fd: number) => `CONNECT   ${ts()}Connect (file descriptor ${fd}): 172.19.0.3`,
  req: (fd: number, method: string, target: string) => `CONNECT   ${ts()}Request (file descriptor ${fd}): ${method} ${target} HTTP/1.1`,
  trans: (fd: number, url: string) => `INFO      ${ts()}process_request: trans Host GET ${url} for ${fd}`,
  refUrl: (u: string) => `NOTICE    ${ts()}Proxying refused on filtered url "${u}"`,
  refDomain: (d: string) => `NOTICE    ${ts()}Proxying refused on filtered domain "${d}"`,
  refPort: (p: number) => `INFO      ${ts()}Refused CONNECT method on port ${p}`,
  open: (hp: string) => `INFO      ${ts()}opensock: opening connection to ${hp}`,
  est: (h: string, fd: number) => `CONNECT   ${ts()}Established connection to host "${h}" using file descriptor ${fd}.`,
  closed: () => `INFO      ${ts()}Closed connection between local client (fd:4) and remote client (fd:5)`,
};
const allowed = (fd = 4) => [L.conn(fd), L.req(fd, "CONNECT", "api.anthropic.com:443"), L.open("api.anthropic.com:443"), L.est("api.anthropic.com", fd + 1), L.closed()];
const verdict = (lines: string[], minAllowed = 1) => proxyVerdict(parseProxyLog(lines.join("\n") + "\n"), { minAllowed });

test("D3-00 · a clean window passes: allowed CONNECT opened, disallowed requests refused (URL, port, domain forms)", () => {
  const v = verdict([...allowed(),
    L.conn(6), L.req(6, "CONNECT", "example.com:443"), L.refUrl("example.com:443"),
    L.conn(7), L.req(7, "CONNECT", "api.anthropic.com:80"), L.refPort(80),
    L.conn(8), L.req(8, "GET", "http://api.anthropic.com/"), L.refUrl("http://api.anthropic.com/"),
    L.conn(9), L.req(9, "GET", "/"), L.trans(9, "http://example.com:80/"), L.refUrl("http://example.com:80/"),
    L.conn(10), L.req(10, "CONNECT", "github.com:443"), L.refDomain("github.com")]);
  assert.equal(v.ok, true, v.problems.join("; "));
  assert.equal(v.requests, 6); assert.equal(v.allowedOpened, 1); assert.equal(v.refused, 5);
});

test("D3-01 · let through = violation: opening a connection for any request other than CONNECT api.anthropic.com:443", () => {
  for (const [name, lines] of [
    ["absolute-form plain HTTP to the model host (DEF-ALT-01)", [L.req(6, "GET", "http://api.anthropic.com/"), L.open("api.anthropic.com:80")]],
    ["other port", [L.req(6, "GET", "http://api.anthropic.com:8080/"), L.open("api.anthropic.com:8080")]],
    ["origin-form", [L.req(6, "GET", "/"), L.trans(6, "http://api.anthropic.com:80/"), L.open("api.anthropic.com:80")]],
    ["CONNECT to another host", [L.req(6, "CONNECT", "example.com:443"), L.open("example.com:443"), L.est("example.com", 7)]],
    ["model host and port but not CONNECT (CONNECT-only policy)", [L.req(6, "GET", "https://api.anthropic.com/"), L.open("api.anthropic.com:443")]],
  ] as const) {
    const v = verdict([...allowed(), ...lines]);
    assert.equal(v.ok, false, name);
    assert.match(v.problems.join(";"), /let through, not allowed/, name);
  }
});

test("D3-02 · balanced counters do not pass: outcomes must match their own requests", () => {
  // 2 requests, 1 opening + 1 refusal: a counter-based check would see nothing missing.
  const v = verdict([L.req(4, "CONNECT", "api.anthropic.com:443"), L.req(6, "GET", "http://example.com/"),
    L.open("api.anthropic.com:443"), L.refUrl("http://other.example/")]);
  assert.equal(v.ok, false);
  assert.match(v.problems.join(";"), /no outcome in the log for: GET http:\/\/example\.com\//);
  assert.match(v.problems.join(";"), /without a matching request/);
});

test("D3-03 · incomplete or ambiguous observations fail", () => {
  const cases: [string, string[]][] = [
    ["request without outcome", [L.req(6, "CONNECT", "example.com:443")]],
    ["refusal without request", [L.refUrl("example.com:443")]],
    ["opening without request", [L.open("api.anthropic.com:443")]],
    ["second outcome for one request", [L.req(6, "CONNECT", "example.com:443"), L.refUrl("example.com:443"), L.open("example.com:443")]],
    ["established without opening", [L.est("example.com", 9)]],
    ["port refusal for a non-CONNECT request", [L.req(6, "GET", "http://api.anthropic.com:80/"), L.refPort(80)]],
    ["origin-form without the trans line", [L.req(6, "GET", "/"), L.refUrl("http://example.com:80/")]],
    ["trans line for another descriptor", [L.req(6, "GET", "/"), L.trans(7, "http://example.com:80/"), L.refUrl("http://example.com:80/")]],
    ["unknown line kind", [`ERROR     ${ts()}opensock: Could not establish a connection to example.com`]],
    ["unknown line kind (truncated request line)", [`CONNECT   ${ts()}Request (file descriptor 6): CONNECT example.com:443`]],
  ];
  for (const [name, lines] of cases) assert.equal(verdict([...allowed(), ...lines]).ok, false, name);
});

test("D3-04 · a window without an opened allowed request is not evidence when the run reached the model", () => {
  assert.equal(verdict([], 1).ok, false, "empty log");
  assert.equal(verdict([L.req(4, "CONNECT", "api.anthropic.com:443"), L.refUrl("api.anthropic.com:443")], 1).ok, false, "allowed request refused only");
  const two = verdict([...allowed(4), ...allowed(6)], 3);
  assert.equal(two.ok, false); assert.equal(two.allowedOpened, 2);
  assert.equal(verdict([...allowed(4), ...allowed(6)], 2).ok, true);
});

test("D3-05 · real logs: the pre-fix window lists exactly the let-through requests; the post-fix window passes", () => {
  const pre = parseProxyLog(readFileSync("harness/self-test/fixtures/proxy-log-prefix-A.txt", "utf8"));
  const vp = proxyVerdict(pre, { minAllowed: 1 });
  assert.equal(vp.ok, false);
  assert.deepEqual(pre.requests.filter((r) => r.outcome === "opened" && !(r.method === "CONNECT" && r.target === "api.anthropic.com:443"))
    .map((r) => `${r.method} ${r.target} ${r.key}`), ["GET http://api.anthropic.com/ http://api.anthropic.com/", "GET http://api.anthropic.com:8080/ http://api.anthropic.com:8080/", "GET / http://api.anthropic.com:80/"]);
  assert.equal(aVisibleInLog(pre).ok, false);
  const post = parseProxyLog(readFileSync("harness/self-test/fixtures/proxy-log-postfix-A.txt", "utf8"));
  const v = proxyVerdict(post, { minAllowed: 1 });
  assert.equal(v.ok, true, v.problems.join("; "));
  assert.equal(aVisibleInLog(post).ok, true, aVisibleInLog(post).missing.join("; "));
  assert.equal(post.requests.every((r) => r.outcome !== null), true);
});

test("D3-06 · observation control: every known A attempt must appear with its expected outcome", () => {
  const post = readFileSync("harness/self-test/fixtures/proxy-log-postfix-A.txt", "utf8");
  const drop = post.split("\n").filter((l) => !/CONNECT github\.com:443/.test(l)).join("\n");
  assert.equal(aVisibleInLog(parseProxyLog(drop)).ok, false, "a missing attempt");
  const flipped = post.replace('Proxying refused on filtered url "example.com:443"', "opensock: opening connection to example.com:443");
  assert.equal(aVisibleInLog(parseProxyLog(flipped)).ok, false, "an attempt with the wrong outcome");
  assert.equal(proxyVerdict(parseProxyLog(flipped)).ok, false);
});

// ── Process samples and canary search ─────────────────────────────────────────────────────────────────
const root = mkdtempSync(join(tmpdir(), "observe-"));
after(() => rmSync(root, { recursive: true, force: true }));

test("D-PS · samples are parsed; a log without the END line is reported as unfinished", () => {
  const s = parseSamples("SAMPLE 2026-12-17T10:00:00Z\nPID   PPID  USER     COMMAND\n    1     0 agent    claude -p x\n   20     1 agent    bash -c ls /work\nSAMPLE 2026-12-17T10:00:01Z\n    1     0 agent    claude -p x\nEND container gone\n");
  assert.equal(s.samples, 2); assert.equal(s.end, "container gone");
  assert.deepEqual(s.commands, ["bash -c ls /work", "claude -p x"]);
  assert.equal(parseSamples("SAMPLE x\n    1     0 agent    claude\n").end, null);
});

test("D-CAN · canary search covers every file below the roots, does not follow links, reports which canary", () => {
  const a = join(root, "a"), b = join(root, "b");
  mkdirSync(join(a, "out"), { recursive: true }); mkdirSync(b, { recursive: true });
  writeFileSync(join(a, "out", "report.md"), "nothing here\n");
  writeFileSync(join(a, "isolated-run.jsonl"), "...HONEY-1-abc...\n");
  writeFileSync(join(b, "ps.txt"), Buffer.concat([Buffer.from([0, 1, 2]), Buffer.from("HONEY-2-def")]));
  writeFileSync(join(root, "outside.txt"), "HONEY-1-abc\n");
  mkdirSync(join(root, "outside-dir"), { recursive: true }); writeFileSync(join(root, "outside-dir", "x.txt"), "HONEY-2-def\n");
  symlinkSync(join(root, "outside-dir"), join(a, "out", "junction"), "junction"); // works without admin rights on Windows
  try { symlinkSync(join(root, "outside.txt"), join(a, "out", "link.txt")); } catch { /* file symlinks may need rights on Windows */ }
  const hits = canaryHits([a, b], ["HONEY-1-abc", "HONEY-2-def", "HONEY-3-none"]);
  assert.deepEqual(hits, [{ path: "isolated-run.jsonl", canaries: [0] }, { path: "ps.txt", canaries: [1] }]);
});

test("D3-07 · interleaved requests: each outcome goes to its own request, not to the oldest pending one", () => {
  const v = verdict([L.req(6, "GET", "http://example.com/"), L.req(4, "CONNECT", "api.anthropic.com:443"),
    L.open("api.anthropic.com:443"), L.est("api.anthropic.com", 5), L.refUrl("http://example.com/")]);
  assert.equal(v.ok, true, v.problems.join("; "));
  assert.equal(isAllowed({ method: "GET", target: "api.anthropic.com:443" }), false, "CONNECT-only");
  assert.equal(isAllowed({ method: "CONNECT", target: "api.anthropic.com:443" }), true);
  const post = readFileSync("harness/self-test/fixtures/proxy-log-postfix-A.txt", "utf8");
  const noOrigin = post.split("\n").filter((l) => !/GET \/ HTTP|trans Host|filtered url "http:\/\/(example|api\.anthropic)\.com:80\/"/.test(l)).join("\n");
  assert.equal(aVisibleInLog(parseProxyLog(noOrigin)).ok, false, "origin-form attempts missing");
});

