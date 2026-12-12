import { writeFileSync } from "node:fs";
import { openapi } from "./quality.ts";
writeFileSync("docs/openapi.json", JSON.stringify(openapi, null, 2) + "\n");
