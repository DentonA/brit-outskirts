// Local verification target for one feature: content digests of everything a verdict depends on.
// The trusted Phase 4 evaluator computes the same from git objects; locally it is informational (E1).
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { bundleDigest } from "../../core/digest.ts";
import { matchesAny } from "../../core/config.ts";
import { evaluateManifest, manifestSchema, type Manifest, type RunLog } from "../../core/manifest-eval.ts";

export interface FeatureFiles {
  manifests: { path: string; manifest: Manifest }[];
  testFiles: string[];
  spec: string[];
  contract: string[];
  testSupport: string[];
  sut: string[];
}

export const manifestPaths = (feature: string) => [`tests/protected/${feature}.manifest.json`, `tests/independent/${feature}/manifest.json`];

export function featureFiles(feature: string, files: readonly string[], root = "."): FeatureFiles {
  const lc = feature.toLowerCase();
  const manifests = manifestPaths(feature)
    .filter((p) => files.includes(p))
    .map((path) => ({ path, manifest: manifestSchema.parse(JSON.parse(readFileSync(join(root, path), "utf8"))) }));
  const testGlobs = manifests.flatMap((m) => m.manifest.files);
  return {
    manifests,
    testFiles: files.filter((f) => matchesAny(f, testGlobs)).sort(),
    spec: files.filter((f) => f.startsWith(`specs/${feature}/`) || f === "specs/schema.ts").sort(),
    contract: files.filter((f) => f === `contracts/${lc}.d.ts` || f === "contracts/sdk.d.ts").sort(),
    testSupport: files.filter((f) => ["package.json", "package-lock.json", "tsconfig.json", "harness.yaml"].includes(f)
      || /^harness\/(cli|core|profiles\/(git|typescript-node))\/.*\.ts$/.test(f)
      || f.startsWith("tests/sdk/") || f.startsWith(`tests/independent/${feature}/`) || manifests.some((m) => m.path === f)).sort(),
    sut: files.filter((f) => f.startsWith("src/")).sort(),
  };
}

export function digestOf(paths: readonly string[], root = "."): string {
  return bundleDigest(paths.map((path) => ({ path, content: readFileSync(join(root, path)) }))).digest;
}

export function featureDigests(ff: FeatureFiles, root = ".") {
  return {
    specDigest: digestOf(ff.spec, root),
    contractDigest: digestOf(ff.contract, root),
    testBundleDigest: digestOf([...new Set([...ff.testFiles, ...ff.testSupport])], root),
    sutDigest: digestOf(ff.sut, root),
  };
}

// Verify and trace use the same path and case checks for managed suites.
export function manifestFindings(ff: FeatureFiles, log: RunLog) {
  return ff.manifests.flatMap(({ path, manifest }) =>
    evaluateManifest(manifest, log, file => file !== null
      && matchesAny(relative(process.cwd(), file).replaceAll("\\", "/"), manifest.files))
      .map(f => ({ ...f, detail: `[${path}] ${f.detail}` })));
}
