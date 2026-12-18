import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "node:test": fileURLToPath(new URL("./tests/mutation/node-test.ts", import.meta.url)) },
  },
  test: {
    // L3 domain suites plus the protected (L1) and independent (L2) suites, measured separately by
    // Stryker attribution (Phase 3). L1/L2 reach the game through #weight and #sdk (package imports).
    include: ["tests/{game,weight,economy,dungeon,save}.test.ts", "tests/{protected,independent}/**/*.test.ts"],
    fileParallelism: false,
    // Stryker perTest instrumentation slows the 3,000-layout dungeon test past the 5 s default
    // on Windows (~0.4 s uninstrumented). 60 s matches the Phase 0 baseline measurements.
    testTimeout: 60_000,
  },
});
