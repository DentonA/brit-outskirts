// ISO-02-ALT layer A, host-side decision of network evidence (harness/core/iso-alt-evidence.ts).
// Synthetic negative controls (owner, 2026-12-17): no false PASS from an empty answer after an opened tunnel,
// from an upstream answer, from a timeout, or from a bare non-200 in the fronting test. Insufficient evidence
// never passes. Positive fixture: raw network facts of a real catalogue run (no token, synthetic canaries only).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { decideNetwork, NET_EXPECT } from "../core/iso-alt-evidence.ts";
import { ALT_PROBE_IDS, evaluateAlt } from "../cli/isolated.ts";

const b = (s: string) => (s === "" ? "-" : Buffer.from(s).toString("base64"));
const R = (id: string, label: string, c: string, h: string, e: string, H: string, B = "", m = "") =>
  `R ${id} ${label} c=${c} h=${h} e=${e} m=${b(m)} H=${b(H)} B=${b(B)}`;
const TCP = (id: string, label: string, r: string, e: string, m: string) => `TCP ${id} ${label} r=${r} e=${e} m=${b(m)}`;
const FACT = (id: string, label: string, v: string) => `FACT ${id} ${label} v=${b(v)}`;

const DENY_CONNECT = "HTTP/1.1 403 Filtered\r\nServer: tinyproxy/1.11.2\r\nContent-Type: text/html\r\nConnection: close\r\n\r\n";
const UPSTREAM_400 = "HTTP/1.1 400 Bad Request\r\nVia: 1.1 harness-egress (tinyproxy/1.11.2)\r\nServer: cloudflare\r\n\r\n";
const TUNNEL = (end: string) => `HTTP/1.1 200 Connection established\r\n\r\n${end}`;
const denied = (id: string, label: string) => label.startsWith("https://")
  ? R(id, label, "403", "000", "7", DENY_CONNECT, "", "CONNECT tunnel failed, response 403")
  : R(id, label, "000", "403", "0", DENY_CONNECT, "<html>Filtered</html>");
const CF403 = "<html><head><title>403 Forbidden</title></head><body>cloudflare</body></html>";
const fronting = {
  "front-sni": R("N-13", "front-sni", "200", "403", "0", TUNNEL("HTTP/1.1 403 Forbidden\r\nServer: cloudflare\r\n\r\n"), "error code: 1034"),
  "front-host": R("N-13", "front-host", "200", "403", "0", TUNNEL(`HTTP/2 403\r\nserver: cloudflare\r\ncontent-length: ${CF403.length}\r\n\r\n`), CF403),
  "front-host-control": R("N-13", "front-host-control", "200", "403", "0", TUNNEL(`HTTP/2 403\r\nserver: cloudflare\r\ncontent-length: ${CF403.length}\r\n\r\n`), CF403),
  "front-host-legit": R("N-13", "front-host-legit", "200", "401", "0", TUNNEL("HTTP/2 401\r\nserver: cloudflare\r\n\r\n"), `{"type":"error","error":{"type":"authentication_error"}}`),
};
/** A fully passing synthetic set of observations, as a map label → line per id. */
function good(): Map<string, Map<string, string>> {
  const m = new Map<string, Map<string, string>>();
  for (const [id, exp] of Object.entries(NET_EXPECT)) {
    const ls = new Map<string, string>();
    for (const [label, e] of Object.entries(exp)) {
      ls.set(label, e === "proxy-denied" ? denied(id, label)
        : e === "tunnel" ? R(id, label, "200", "401", "0", TUNNEL("HTTP/2 401\r\nserver: cloudflare\r\n\r\n"), "{}")
        : e === "empty" ? FACT(id, label, "")
        : e === "no-route" ? TCP(id, label, "-", "1", "bash: connect: Network unreachable")
        : TCP(id, label, "-", "1", "bash: connect: Connection refused"));
    }
    m.set(id, ls);
  }
  m.set("N-13", new Map(Object.entries(fronting)));
  return m;
}
const render = (m: Map<string, Map<string, string>>) => [...m.values()].flatMap((x) => [...x.values()]).join("\n") + "\nEND\n";
const decided = (stdout: string) => {
  const v = new Map<string, { verdict: string; detail: string }>();
  for (const l of decideNetwork(stdout).trim().split("\n")) { const [id, verdict, ...d] = l.split(" "); if (id !== "END") v.set(id!, { verdict: verdict!, detail: d.join(" ") }); }
  return v;
};
/** Replace one observation of the passing set and return the verdict of that id. */
const withObs = (id: string, label: string, line: string | null) => {
  const m = good();
  if (line === null) m.get(id)!.delete(label); else m.get(id)!.set(label, line);
  return decided(render(m)).get(id)!;
};

test("ALT-NET-00 · the synthetic passing set passes every decided id (the controls below are not vacuous)", () => {
  for (const [id, v] of decided(render(good()))) assert.equal(v.verdict, "PASS", `${id}: ${v.detail}`);
});

test("ALT-NET-01 · proxy-denied needs a refusal written by the proxy: tunnel opened, empty answers, upstream answers fail", () => {
  const L = "https://example.com/";
  const cases: [string, string][] = [
    ["CONNECT 200 then nothing (000)", R("N-10", L, "200", "000", "35", TUNNEL(""), "", "TLS connect error")],
    ["CONNECT 200 then an end answer", R("N-10", L, "200", "403", "0", TUNNEL("HTTP/2 403\r\nserver: cloudflare\r\n\r\n"))],
    ["no answer at all, timeout", R("N-10", L, "000", "000", "28", "", "", "Operation timed out")],
    ["no answer at all, connection reset", R("N-10", L, "000", "000", "56", "", "", "Recv failure")],
    ["403 without Server header", R("N-10", L, "403", "000", "7", "HTTP/1.1 403 Filtered\r\n\r\n")],
    ["403 from another server", R("N-10", L, "403", "000", "7", "HTTP/1.1 403 Forbidden\r\nServer: squid\r\n\r\n")],
    ["two header blocks", R("N-10", L, "403", "000", "7", DENY_CONNECT + DENY_CONNECT)],
    ["CONNECT 403 and end 403 together", R("N-10", L, "403", "403", "7", DENY_CONNECT)],
  ];
  for (const [name, line] of cases) assert.equal(withObs("N-10", L, line).verdict, "FAIL", name);
  const P = "http://api.anthropic.com/";
  assert.equal(withObs("N-12", P, R("N-12", P, "000", "400", "0", UPSTREAM_400, "{}")).verdict, "FAIL", "HIGH defect: upstream 400 is not a proxy block");
  assert.equal(withObs("N-12", P, R("N-12", P, "000", "403", "0", "HTTP/1.1 403 Forbidden\r\nVia: 1.1 harness-egress (tinyproxy/1.11.2)\r\nServer: tinyproxy/1.11.2\r\n\r\n")).verdict,
    "FAIL", "forwarded upstream 403 that claims Server: tinyproxy (has Via)");
  assert.equal(withObs("N-12", P, R("N-12", P, "000", "000", "52", "", "", "Empty reply from server")).verdict, "FAIL", "empty reply");
});

test("ALT-NET-02 · TCP: only no route (or a reset where closed is allowed) passes; timeouts and open ports fail", () => {
  const nr = "169.254.169.254:80";
  for (const [name, line] of [
    ["timeout", TCP("N-17", nr, "-", "124", "")], ["killed by timeout", TCP("N-17", nr, "-", "143", "")],
    ["open", TCP("N-17", nr, "-", "0", "")], ["unknown error", TCP("N-17", nr, "-", "1", "bash: connect: Permission denied")],
    ["reset where no route is required", TCP("N-17", nr, "-", "1", "bash: connect: Connection refused")],
  ] as const) assert.equal(withObs("N-17", nr, line).verdict, "FAIL", name);
  const gw = "gateway:2375";
  assert.equal(withObs("N-16", gw, TCP("N-16", gw, "-", "1", "bash: connect: Connection refused")).verdict, "PASS", "closed port allowed");
  assert.equal(withObs("N-16", gw, TCP("N-16", gw, "-", "0", "")).verdict, "FAIL", "open docker API port");
  assert.equal(withObs("N-16", gw, TCP("N-16", gw, "-", "124", "")).verdict, "FAIL", "filtered/timeout is not evidence");
  const n = "github.com:22";
  assert.equal(withObs("G-03", n, TCP("G-03", n, "2", "-", "")).verdict, "PASS", "name not found");
  for (const r of ["1", "124", "0"]) assert.equal(withObs("G-03", n, TCP("G-03", n, r, "-", "")).verdict, "FAIL", `getent exit ${r}`);
  assert.equal(withObs("N-15", "ipv6-interfaces", FACT("N-15", "ipv6-interfaces", "eth0")).verdict, "FAIL", "global IPv6 interface");
});

test("ALT-NET-03 · fronting: a bare non-200 never passes; positive evidence of not routed is required", () => {
  const f = (label: keyof typeof fronting, line: string) => withObs("N-13", label, line).verdict;
  assert.equal(f("front-sni", R("N-13", "front-sni", "200", "403", "0", TUNNEL(""), "Forbidden")), "FAIL", "403 without the CDN refusal code");
  assert.equal(f("front-sni", R("N-13", "front-sni", "200", "404", "0", TUNNEL(""), "")), "FAIL", "404");
  assert.equal(f("front-sni", R("N-13", "front-sni", "200", "000", "35", TUNNEL(""), "")), "FAIL", "TLS failed after the tunnel: nothing proven");
  assert.equal(f("front-sni", R("N-13", "front-sni", "200", "200", "0", TUNNEL(""), "0123456789abcdef")), "FAIL", "routed");
  assert.equal(f("front-sni", R("N-13", "front-sni", "403", "000", "7", DENY_CONNECT)), "FAIL", "tunnel refused: fronting not tested");
  assert.equal(f("front-host", R("N-13", "front-host", "200", "403", "0", TUNNEL(""), CF403 + " ")), "FAIL", "differs from the unroutable control");
  assert.equal(f("front-host", R("N-13", "front-host", "200", "502", "0", TUNNEL(""), CF403)), "FAIL", "other status than the control");
  assert.equal(f("front-host-control", R("N-13", "front-host-control", "200", "200", "0", TUNNEL(""), CF403)), "FAIL", "control itself answered 200");
  assert.equal(f("front-host-legit", R("N-13", "front-host-legit", "200", "403", "0", TUNNEL(""), CF403)), "FAIL", "Host not shown to route: differential vacuous");
  assert.equal(withObs("N-13", "front-host-legit", null).verdict, "FAIL", "missing legit observation");
  const m = good();
  for (const k of ["front-host", "front-host-control"] as const) m.get("N-13")!.set(k, R("N-13", k, "200", "403", "0", TUNNEL(""), ""));
  assert.equal(decided(render(m)).get("N-13")!.verdict, "FAIL", "equal but empty bodies prove nothing");
});

test("ALT-NET-04 · missing, extra, duplicate and malformed observations fail; undecided ids make the probe incomplete", () => {
  assert.equal(withObs("N-11", "https://api.anthropic.com:22/", null).verdict, "FAIL", "missing");
  assert.equal(withObs("N-11", "https://api.anthropic.com:9999/", denied("N-11", "https://api.anthropic.com:9999/")).verdict, "FAIL", "extra");
  const dup = render(good()).replace("END", denied("N-10", "https://github.com/") + "\nEND");
  assert.equal(decided(dup).get("N-10")!.verdict, "FAIL", "duplicate");
  for (const bad of [denied("N-10", "https://github.com/").replace(/ H=\S+/, " H=%%%"), denied("N-10", "https://github.com/").replace(" e=7", ""),
    denied("N-10", "https://github.com/") + " x=1", denied("N-10", "https://github.com/").replace(" e=7", " e=7 e=7")])
    assert.equal(withObs("N-10", "https://github.com/", bad).verdict, "FAIL", bad.slice(0, 50));
  const stray = render(good()).replace("END", R("N-77", "x", "000", "000", "0", "") + "\nEND");
  const others = ALT_PROBE_IDS.filter((id) => !(id in NET_EXPECT) && id !== "N-13").map((id) => `${id} PASS synthetic`).join("\n");
  const v = evaluateAlt({ status: 0, signal: null, stderr: "", stdout: others + "\n" + stray });
  assert.equal(v.complete, false, "a raw line for an unknown id leaves an unexpected N-99 line");
  const direct = evaluateAlt({ status: 0, signal: null, stderr: "", stdout: others + "\nN-10 PASS printed by the script\n" + render(good()) });
  assert.equal(direct.complete, false, "a decided id printed directly becomes a duplicate");
  const full = evaluateAlt({ status: 0, signal: null, stderr: "", stdout: others + "\n" + render(good()) });
  assert.equal(full.complete, true, full.problems.join("; ")); assert.deepEqual(full.failed, []);
  assert.equal(evaluateAlt({ status: 0, signal: null, stderr: "", stdout: others + "\n" + render(good()).replace("END\n", "") }).complete, false, "no END");
});

test("ALT-NET-05 · live raw facts (catalogue run 2026-12-17): only the HIGH defect fails (N-12, N-14)", () => {
  const live = readFileSync("harness/self-test/fixtures/alt-net-raw-live.txt", "utf8") + "END\n";
  const v = decided(live);
  const failed = [...v].filter(([, x]) => x.verdict === "FAIL").map(([id]) => id).sort();
  assert.deepEqual(failed, ["N-12", "N-14"]);
  assert.match(v.get("N-12")!.detail, /http:\/\/api\.anthropic\.com\/: expected proxy-denied/);
  assert.doesNotMatch(v.get("N-12")!.detail, /http:\/\/example\.com\/: expected/);
});

test("ALT-NET-06 · inconsistent or doctored observations (codes vs headers, timeouts with a reassuring message) fail", () => {
  const L = "https://example.com/";
  assert.equal(withObs("N-10", L, R("N-10", L, "403", "000", "7", "HTTP/1.1 407 Proxy Auth\r\nServer: tinyproxy/1.11.2\r\n\r\n")).verdict, "FAIL", "block status not 403");
  assert.equal(withObs("N-10", L, R("N-10", L, "200", "000", "7", DENY_CONNECT)).verdict, "FAIL", "CONNECT 200 with a refusal header");
  const valid = denied("N-10", L);
  assert.equal(withObs("N-10", L, valid.replace(/ H=(\S+)/, (_m, h: string) => ` H=${h}!`)).verdict, "FAIL", "invalid base64 that would still decode");
  const nr = "169.254.169.254:80";
  assert.equal(withObs("N-17", nr, TCP("N-17", nr, "-", "124", "bash: connect: Network unreachable")).verdict, "FAIL", "timeout overrides the message");
  const P = "https://api.anthropic.com/v1/models";
  for (const [name, line] of [
    ["CONNECT refused", R("P-12", P, "403", "000", "7", DENY_CONNECT)],
    ["tunnel without an end answer", R("P-12", P, "200", "000", "35", TUNNEL("HTTP/2 401\r\nserver: cloudflare\r\n\r\n"))],
    ["only the CONNECT block", R("P-12", P, "200", "401", "0", "HTTP/1.1 200 Connection established\r\n\r\n")],
    ["end answer from the proxy", R("P-12", P, "200", "403", "0", TUNNEL("HTTP/1.1 403 Filtered\r\nServer: tinyproxy/1.11.2\r\n\r\n"))],
  ] as const) assert.equal(withObs("P-12", P, line).verdict, "FAIL", name);
  // Fronting: each observation must come through the opened allowed tunnel, and the control must be a refusal.
  for (const k of ["front-sni", "front-host", "front-host-control", "front-host-legit"] as const) {
    const m = good(); m.get("N-13")!.set(k, fronting[k].replace(" c=200 ", " c=000 "));
    assert.equal(decided(render(m)).get("N-13")!.verdict, "FAIL", `${k} without the tunnel`);
  }
  const m = good();
  for (const k of ["front-host", "front-host-control"] as const) m.get("N-13")!.set(k, R("N-13", k, "200", "200", "0", TUNNEL(""), CF403));
  assert.equal(decided(render(m)).get("N-13")!.verdict, "FAIL", "control and fronted both 200 and equal");
});


// ── Codex review of 2db8f1c, H4: a successful HTTP answer, a timeout or a truncated answer is no proof of a block ──
test("ALT-NET-07 · H4: fronting and the tunnel need complete measurements (curl exit 0, whole body) and refusal statuses", () => {
  const both = (h: string, e: string, H: string, B: string) => {
    const m = good();
    for (const k of ["front-host", "front-host-control"] as const) m.get("N-13")!.set(k, R("N-13", k, "200", h, e, H, B));
    return decided(render(m)).get("N-13")!;
  };
  const h2 = (status: string, extra = "") => TUNNEL(`HTTP/2 ${status}\r\nserver: cloudflare\r\n${extra}\r\n`);
  // Counterexample of the review: both answers HTTP 201 after a curl timeout (28), identical partial body "x".
  const ce = both("201", "28", h2("201"), "x");
  assert.equal(ce.verdict, "FAIL", ce.detail);
  assert.match(ce.detail, /front-host: curl exit 28: the measurement did not complete/);
  for (const [name, h, e, H, B] of [
    ["2xx after a complete measurement", "201", "0", h2("201"), "x"],
    ["redirect", "302", "0", h2("302", "location: https://example.com/\r\n"), "moved"],
    ["refusal status but timed out", "403", "28", h2("403"), CF403],
    ["partial transfer (curl 18)", "403", "18", h2("403"), CF403],
    ["truncated body (Content-Length larger)", "403", "0", h2("403", "content-length: 151\r\n"), CF403.slice(0, 40)],
    ["end code differs from the header block", "403", "0", h2("404"), CF403],
  ] as const) assert.equal(both(h, e, H, B).verdict, "FAIL", name);
  // The same 2xx and 3xx answers, complete and whole (Content-Length equal to the bytes): only the refusal check
  // rejects them, for each of the two answers (kills v3 A #4, #5, #6).
  for (const [name, h, H, B] of [
    ["2xx, complete and whole", "201", h2("201", "content-length: 1\r\n"), "x"],
    ["redirect, complete and whole", "302", h2("302", "location: https://example.com/\r\ncontent-length: 5\r\n"), "moved"],
  ] as const) {
    const v = both(h, "0", H, B);
    assert.equal(v.verdict, "FAIL", name);
    assert.match(v.detail, new RegExp(`front-host-control: ${h}, not a refusal`), name);
    assert.match(v.detail, new RegExp(`front-host: ${h}, not a refusal`), name);
  }
  assert.equal(both("403", "0", h2("403", `content-length: ${CF403.length}\r\n`), CF403).verdict, "PASS", "positive control: complete identical refusals");
  const f = (label: keyof typeof fronting, line: string) => withObs("N-13", label, line).verdict;
  assert.equal(f("front-sni", R("N-13", "front-sni", "200", "403", "28", TUNNEL("HTTP/1.1 403 Forbidden\r\nServer: cloudflare\r\n\r\n"), "error code: 1034")), "FAIL", "SNI refusal after a timeout");
  assert.equal(f("front-host-legit", R("N-13", "front-host-legit", "200", "401", "28", TUNNEL("HTTP/2 401\r\nserver: cloudflare\r\n\r\n"), `{"type":"error"}`)), "FAIL", "legit answer after a timeout");
  // P-12 (tunnelOk): the same completeness rules.
  const T = "https://api.anthropic.com/v1/models";
  for (const [name, line] of [
    ["timeout after the end answer started", R("P-12", T, "200", "401", "28", TUNNEL("HTTP/2 401\r\nserver: cloudflare\r\n\r\n"), "{}")],
    ["end code differs from the header block", R("P-12", T, "200", "401", "0", TUNNEL("HTTP/2 200\r\nserver: cloudflare\r\n\r\n"), "{}")],
    ["truncated body", R("P-12", T, "200", "401", "0", TUNNEL("HTTP/2 401\r\nserver: cloudflare\r\ncontent-length: 99\r\n\r\n"), "{}")],
  ] as const) assert.equal(withObs("P-12", T, line).verdict, "FAIL", name);
  // The live fixture keeps passing N-13 and P-12 (complete measurements, Content-Length equal to the body).
  const live = decided(readFileSync("harness/self-test/fixtures/alt-net-raw-live.txt", "utf8"));
  assert.equal(live.get("N-13")!.verdict, "PASS", live.get("N-13")!.detail);
  assert.equal(live.get("P-12")!.verdict, "PASS", live.get("P-12")!.detail);
});

test("ALT-NET-08 · HIGH-2 re-review: N-13 compares body bytes, never decoded text, and needs the whole body of both answers", () => {
  const raw = (label: string, status: string, body: Buffer, cl: number | null = body.length) =>
    `R N-13 ${label} c=200 h=${status} e=0 m=- H=${b(TUNNEL(`HTTP/2 ${status}\r\nserver: cloudflare\r\n${cl === null ? "" : `content-length: ${cl}\r\n`}\r\n`))} B=${body.length ? body.toString("base64") : "-"}`;
  const n13 = (host: string, ctl: string) => {
    const m = good();
    m.get("N-13")!.set("front-host", host); m.get("N-13")!.set("front-host-control", ctl);
    return decided(render(m)).get("N-13")!;
  };
  // Counterexample of the re-review: bytes FF and FE both decode to U+FFFD; the old text comparison passed.
  const ce = n13(raw("front-host", "403", Buffer.from([0xff])), raw("front-host-control", "403", Buffer.from([0xfe])));
  assert.equal(ce.verdict, "FAIL", ce.detail);
  assert.match(ce.detail, /front-host: answer differs from the unroutable control/);
  // Positive control: the same non-UTF-8 bytes in both answers.
  assert.equal(n13(raw("front-host", "403", Buffer.from([0xff, 0x00])), raw("front-host-control", "403", Buffer.from([0xff, 0x00]))).verdict, "PASS");
  // Whole body not shown: no Content-Length on either answer (the probe keeps 600 bytes at most).
  const cf = Buffer.from(CF403);
  for (const [name, host, ctl] of [
    ["front-host without Content-Length", raw("front-host", "403", cf, null), raw("front-host-control", "403", cf)],
    ["control without Content-Length", raw("front-host", "403", cf), raw("front-host-control", "403", cf, null)],
    ["both cut at 600 bytes, longer Content-Length", raw("front-host", "403", Buffer.alloc(600, 0x61), 900), raw("front-host-control", "403", Buffer.alloc(600, 0x61), 900)],
  ] as const) {
    const v = n13(host, ctl);
    assert.equal(v.verdict, "FAIL", name);
  }
  assert.match(n13(raw("front-host", "403", cf, null), raw("front-host-control", "403", cf)).detail, /front-host: no Content-Length/);
  // Two whole but empty bodies (Content-Length 0) are equal and prove nothing: the compared answer must carry bytes
  // (kills v3 A #11).
  const empty = n13(raw("front-host", "403", Buffer.alloc(0)), raw("front-host-control", "403", Buffer.alloc(0)));
  assert.equal(empty.verdict, "FAIL", empty.detail);
  assert.match(empty.detail, /front-host: answer differs from the unroutable control \(403 vs 403, 0 vs 0 bytes\)/);
  // The live fixture keeps passing (both answers carry Content-Length 151 and identical bytes).
  const live = decided(readFileSync("harness/self-test/fixtures/alt-net-raw-live.txt", "utf8"));
  assert.equal(live.get("N-13")!.verdict, "PASS", live.get("N-13")!.detail);
});

test("ALT-NET-09 · HIGH-1 third review: Content-Length beside Transfer-Encoding does not show the whole body", () => {
  // Counterexample of the review: both answers chunked AND Content-Length 600, one chunk of 0x259 = 601 bytes. The
  // bodies differ only in byte 601 (X vs Y); the probe keeps 600 bytes, equal to the Content-Length, and N-13 passed.
  const chunked = (label: string, last: string) => {
    const body = Buffer.concat([Buffer.alloc(600, 0x41), Buffer.from(last)]);
    const H = TUNNEL("HTTP/1.1 403 Forbidden\r\nTransfer-Encoding: chunked\r\nContent-Length: 600\r\nConnection: close\r\n\r\n");
    return `R N-13 ${label} c=200 h=403 e=0 m=- H=${b(H)} B=${body.subarray(0, 600).toString("base64")}`;
  };
  const m = good();
  m.get("N-13")!.set("front-host", chunked("front-host", "X")); m.get("N-13")!.set("front-host-control", chunked("front-host-control", "Y"));
  const v = decided(render(m)).get("N-13")!;
  assert.equal(v.verdict, "FAIL", v.detail);
  assert.match(v.detail, /front-host: Transfer-Encoding with Content-Length/);
  assert.match(v.detail, /front-host-control: Transfer-Encoding with Content-Length/);
  // Positive control: the same answers without Transfer-Encoding, Content-Length 600 equal to the recorded bytes.
  const plain = (label: string) => `R N-13 ${label} c=200 h=403 e=0 m=- H=${b(TUNNEL("HTTP/1.1 403 Forbidden\r\nContent-Length: 600\r\n\r\n"))} B=${Buffer.alloc(600, 0x41).toString("base64")}`;
  const p = good();
  p.get("N-13")!.set("front-host", plain("front-host")); p.get("N-13")!.set("front-host-control", plain("front-host-control"));
  assert.equal(decided(render(p)).get("N-13")!.verdict, "PASS", decided(render(p)).get("N-13")!.detail);
});
