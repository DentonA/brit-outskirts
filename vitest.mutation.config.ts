import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "node:test": fileURLToPath(new URL("./tests/mutation/node-test.ts", import.meta.url)) },
  },
  test: {
    include: ["tests/{game,weight,economy,dungeon,save}.test.ts"],
    fileParallelism: false,
    // Stryker perTest instrumentation slows the 3,000-layout dungeon test past the 5 s default
    // on Windows (~0.4 s uninstrumented). 60 s matches the Phase 0 baseline measurements.
    testTimeout: 60_000,
  },
});
