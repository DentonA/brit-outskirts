// HARNESS-ARCH-01: dependency direction inside the harness and independence of the test side.
//   core ← profiles ← cli; core never imports a profile, cli or project code.
//   tests/sdk reaches the game only through the facades (#<feature>, src/api).
//   an oracle imports nothing from the game or the SDK; L1/L2 tests use facades, SDK and their oracle.
import { dirname, posix } from "node:path";
import ts from "typescript";

export interface LayerViolation { file: string; specifier: string; rule: string }

type Rule = { name: string; applies: (f: string) => boolean; allow: (spec: string, resolved: string | null, file: string) => boolean };

const nodeOrPkg = (pkgs: string[]) => (s: string) => s.startsWith("node:") || pkgs.includes(s);
const facade = (s: string) => /^#[a-z]+$/.test(s) && s !== "#sdk";

const RULES: Rule[] = [
  { name: "core imports only core, node and zod/yaml", applies: (f) => f.startsWith("harness/core/"),
    allow: (s, r) => nodeOrPkg(["zod", "yaml"])(s) || (r?.startsWith("harness/core/") ?? false) },
  { name: "profiles import core or profiles only", applies: (f) => f.startsWith("harness/profiles/"),
    allow: (s, r) => nodeOrPkg(["zod", "yaml", "typescript"])(s) || (r !== null && /^harness\/(core|profiles)\//.test(r)) },
  { name: "cli imports harness code and the spec schema, never the game", applies: (f) => f.startsWith("harness/cli/"),
    allow: (s, r) => nodeOrPkg(["zod", "yaml", "typescript"])(s) || (r !== null && (/^harness\/(core|profiles|cli)\//.test(r) || r === "specs/schema.ts")) },
  { name: "self-tests import harness code, specs and the guard only", applies: (f) => f.startsWith("harness/self-test/"),
    allow: (s, r) => nodeOrPkg(["zod", "yaml", "typescript"])(s) || (r !== null && /^(harness\/|specs\/|\.claude\/hooks\/)/.test(r)) },
  { name: "specs import only zod", applies: (f) => f.startsWith("specs/"), allow: (s) => s === "zod" },
  { name: "sdk reaches the game only through a facade", applies: (f) => f.startsWith("tests/sdk/"),
    allow: (s, r) => s.startsWith("node:") || facade(s) || (r?.startsWith("tests/sdk/") ?? false) || (r?.startsWith("src/api/") ?? false) },
  { name: "oracle imports neither the game nor the SDK", applies: (f) => /^tests\/(independent|protected)\/.*oracle\.ts$/.test(f),
    allow: (s, r, f) => nodeOrPkg(["fast-check"])(s) || (r !== null && dirname(r) === dirname(f) && !r.endsWith(".test.ts")) },
  { name: "L1/L2 tests use facades, the SDK and their oracle only", applies: (f) => /^tests\/(independent|protected)\/.*\.test\.ts$/.test(f),
    allow: (s, r, f) => nodeOrPkg(["fast-check"])(s) || facade(s) || s === "#sdk" || (r !== null && dirname(r) === dirname(f))
      || (s === "yaml" && f.startsWith("tests/protected/")) },   // L1 drivers read their table from the spec
];

export function layerViolations(file: string, source: string): LayerViolation[] {
  const rules = RULES.filter((r) => r.applies(file));
  if (!rules.length) return [];
  const out: LayerViolation[] = [];
  const info = ts.preProcessFile(source, true, true);
  for (const ref of [...info.importedFiles, ...info.referencedFiles]) {
    const spec = ref.fileName;
    const resolved = spec.startsWith(".") ? posix.normalize(posix.join(posix.dirname(file), spec)) : null;
    for (const r of rules) if (!r.allow(spec, resolved, file)) out.push({ file, specifier: spec, rule: r.name });
  }
  if (/\b(require|import)\s*\(/.test(source.replace(/\/\/.*$/gm, "")) && /^tests\/(independent|protected|sdk)\//.test(file)) {
    out.push({ file, specifier: "dynamic", rule: "no dynamic imports on the test side" });
  }
  return out;
}
