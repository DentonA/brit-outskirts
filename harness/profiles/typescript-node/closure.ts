// Transitive TCB closure for TypeScript/Node: imports and literal file reads reachable from
// trusted entry points. ts.preProcessFile is only an initial detector (R4): anything it cannot
// resolve statically is reported, never silently dropped.
import { readFileSync } from "node:fs";
import { join, posix } from "node:path";
import ts from "typescript";
import { matchesAny, type HarnessConfig } from "../../core/config.ts";

export interface ClosureReport {
  closure: Set<string>;             // repo-relative files that are TCB by dependency
  boundaryViolations: string[];     // trusted file → src/** outside sutBoundary
  unresolved: string[];             // dynamic imports/reads or unresolved specifiers
  packages: Set<string>;            // bare package imports (covered by lockfile in TCB)
}

const READ_CALL = /\b(?:readFileSync|readFile|createReadStream)\(\s*(["'`])([^"'`$]+)\1/g;
const DYNAMIC_READ = /\b(?:readFileSync|readFile|createReadStream)\(\s*(?!["'`])[^)]*/g;
const DYNAMIC_IMPORT = /\bimport\(\s*(?!["'])/g;

export function computeClosure(cfg: HarnessConfig, trackedFiles: readonly string[], root = ".", read = (file: string) => readFileSync(join(root, file), "utf8")): ClosureReport {
  const report: ClosureReport = { closure: new Set(), boundaryViolations: [], unresolved: [], packages: new Set() };
  const imports = packageImports(read("package.json"));
  const available = new Set(trackedFiles);
  const queue = trackedFiles.filter((f) => matchesAny(f, cfg.tcbEntrypoints));
  const seen = new Set<string>();
  while (queue.length) {
    const file = queue.shift()!;
    if (seen.has(file)) continue;
    seen.add(file);
    report.closure.add(file);
    if (!available.has(file) || !/\.(?:[cm]?[jt]s|tsx)$/.test(file)) continue;
    const source = read(file);
    const specifiers = ts.preProcessFile(source, true, true).importedFiles.map((f) => f.fileName);
    for (const spec of specifiers) {
      const target = resolve(file, spec, imports);
      if (target === null) { report.packages.add(spec.split("/").slice(0, spec.startsWith("@") ? 2 : 1).join("/")); continue; }
      if (target === undefined) { report.unresolved.push(file + " → " + spec); continue; }
      if (target.startsWith("src/")) {
        if (!matchesAny(target, cfg.sutBoundary)) report.boundaryViolations.push(file + " → " + target);
        continue; // the system under test is never TCB
      }
      queue.push(target);
    }
    for (const m of source.matchAll(READ_CALL)) {
      const target = posix.normalize(m[2]!);
      if (target.startsWith("src/")) continue;
      if (!target.startsWith("..") && !target.startsWith("/")) report.closure.add(target);
    }
    if (DYNAMIC_READ.test(source)) report.unresolved.push(file + ": non-literal file read");
    DYNAMIC_READ.lastIndex = 0;
    if (DYNAMIC_IMPORT.test(source)) report.unresolved.push(file + ": non-literal dynamic import");
    DYNAMIC_IMPORT.lastIndex = 0;
  }
  return report;
}

/** null = bare package; undefined = could not resolve; string = repo-relative file. */
function resolve(from: string, spec: string, imports: Record<string, string>): string | null | undefined {
  if (spec.startsWith("node:")) return null;
  if (spec.startsWith("#")) return imports[spec] ? posix.normalize(imports[spec]!.replace(/^\.\//, "")) : undefined;
  if (!spec.startsWith(".")) return null;
  const base = posix.normalize(posix.join(posix.dirname(from), spec));
  return base;
}

function packageImports(source: string): Record<string, string> {
  const pkg = JSON.parse(source) as { imports?: Record<string, string> };
  return pkg.imports ?? {};
}
