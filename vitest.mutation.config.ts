import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "node:test": fileURLToPath(new URL("./tests/mutation/node-test.ts", import.meta.url)) },
  },
  test: {
    include: ["tests/{game,weight,economy,dungeon,save}.test.ts"],
    fileParallelism: false,
  },
});
