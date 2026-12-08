// npm run gate -- <patch.diff> [--json]     Gate any unified diff against shake-1.
// npm run gate -- --scope                   Show what a fix for shake-1 may touch (the graph's allow-list).
// Works from any folder. The Node host only reads files; all logic is in the portable core (src/core.mjs).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setup } from "./setup.mjs";
import { buildCodeGraph } from "./codegraph.mjs";
import { Graph } from "./db.mjs";
import { createCore } from "./core.mjs";

const args = process.argv.slice(2);
const json = args.includes("--json");
const scopeOnly = args.includes("--scope");
const fileArg = args.find(a => !a.startsWith("--"));
const file = fileArg ? path.resolve(fileArg) : null; // resolve against the caller's folder before moving
process.chdir(fileURLToPath(new URL("..", import.meta.url)));
if (!file && !scopeOnly) { console.error("usage: npm run gate -- <patch.diff> [--json]   |   npm run gate -- --scope"); process.exit(2); }
setup({ quiet: true });
const core = createCore({ newGraph: () => new Graph(), queriesText: fs.readFileSync("cypher/shakefix.cypher", "utf8"), codegraph: buildCodeGraph() });
const payload = JSON.parse(fs.readFileSync("results/shake-1.payload.json", "utf8"));
const shake = core.openShake(payload);
if (scopeOnly) {
  console.log(JSON.stringify({ ...core.describe(shake), route: payload.route,
    rules: ["Change only files in scope. Files with alsoOn screens need human approval (HOLD).",
      "Add a NEW regression test under src/frontend/cypress/e2e/. Never edit or delete a guard test.",
      "Anything else is BLOCKED."] }, null, 2));
  core.closeShake(shake);
  process.exit(0);
}
const r = core.checkPatch(shake, fs.readFileSync(file, "utf8"));
if (json) {
  console.log(JSON.stringify({ patch: file, ...r }, null, 2));
} else {
  console.log(`\nShake: "${payload.said}" on ${payload.route}\nPatch: ${file}\n\nVERDICT: ${r.verdict}${r.note ? ` (${r.note})` : ""}\n`);
  for (const x of r.files) {
    console.log(`  ${x.verdict.padEnd(5)}  ${x.file.replace("src/frontend/", "")}  [${x.fn}]\n         ${x.why}${x.via?.length ? `\n         nearest link: ${x.via.map(v => String(v).split("/").pop()).join(" -> ")}` : ""}`);
  }
  console.log("");
}
core.closeShake(shake);
process.exit(r.verdict === "BLOCK" ? 1 : 0);
