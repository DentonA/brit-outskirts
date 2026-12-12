import { fetchReport } from "./quality.ts";
import { exportRun } from "./telemetry.ts";

const run = await fetchReport("http://127.0.0.1:9464");
await exportRun(run);
console.log("Exported " + run.finishedAt + " · http://127.0.0.1:3000/d/brit-quality");
