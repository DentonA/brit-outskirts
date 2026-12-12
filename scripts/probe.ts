import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

// Small, deliberate faults. Each must fail its own test, not just crash the runner.
const probes = [
  ["TRADE-01", "model.ts", 'item.owner = "sold";', 'item.owner = "pack";'],
  ["CRAFT-01", "model.ts", "roll * 100 < ordinary ?", "roll * 100 <= ordinary ?"],
  ["VAULT-01", "mining.ts", "if (s.mine.locker) return false;", ""],
  ["DAY-01", "expedition.ts", 'position(s, i, "chest");', 'position(s, i, "cache");'],
  ["ARCH-01", "model.ts", "export interface Position", 'import "./ui.ts";\nexport interface Position'],
] as const;

const sandbox = mkdtempSync(resolve(".probe-"));
function run(suite: string) {
  const result = spawnSync(process.execPath, [
    "--import", "tsx", "--test", "--test-reporter=tap", "tests/" + suite + ".test.ts",
  ], { cwd: sandbox, encoding: "utf8", timeout: 30_000 });
  if (result.error) throw result.error;
  return { status: result.status, log: result.stdout + result.stderr };
}

try {
  cpSync("src", sandbox + "/src", { recursive: true });
  cpSync("tests", sandbox + "/tests", { recursive: true });
  for (const suite of ["architecture", "economy"]) {
    const baseline = run(suite);
    if (baseline.status !== 0) throw new Error("Broken baseline\n" + baseline.log);
  }
  for (const [id, file, before, after] of probes) {
    const original = readFileSync("src/" + file, "utf8");
    if (original.split(before).length !== 2) {
      throw new Error(id + " probe no longer matches one location in " + file + ". Review the fault.");
    }
    const target = sandbox + "/src/" + file;
    writeFileSync(target, original.replace(before, after));
    const result = run(id === "ARCH-01" ? "architecture" : "economy");
    writeFileSync(target, original);
    if (result.status !== 1 || !new RegExp("^not ok \\d+ - " + id + " ", "m").test(result.log)) {
      throw new Error(id + " did not detect the expected fault in " + file + "\n" + result.log);
    }
    console.log(id + " detected the injected fault in " + file);
  }
} finally {
  rmSync(sandbox, { force: true, recursive: true });
}
