import { readFileSync } from "node:fs";
import { qualityServer } from "./quality.ts";

qualityServer(() => JSON.parse(readFileSync("test-results/quality.json", "utf8")))
  .listen(9464, "127.0.0.1", () => console.log("GET http://127.0.0.1:9464/v1/quality"));
