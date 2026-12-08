// npm run gate -- <patch.diff> [--json]     Gate any unified diff against shake-1.
// The Node host only reads files; all logic is in the portable core (src/core.mjs).
import fs from "node:fs";
import { setup } from "./setup.mjs";
import { buildCodeGraph } from "./codegraph.mjs";
import { Graph } from "./db.mjs";
import { createCore } from "./core.mjs";

const args = process.argv.slice(2);
const json = args.includes("--json");
const file = args.find(a => !a.startsWith("--"));
if (!file) { console.error("usage: npm run gate -- <patch.diff> [--json]   (try fixtures/patches/P03.diff)"); process.exit(2); }
setup({ quiet: true });
const core = createCore({ newGraph: () => new Graph(), queriesText: fs.readFileSync("cypher/shakefix.cypher", "utf8"), codegraph: buildCodeGraph() });
const payload = JSON.parse(fs.readFileSync("results/shake-1.payload.json", "utf8"));
const shake = core.openShake(payload);
const r = core.checkPatch(shake, fs.readFileSync(file, "utf8"));
if (json) {
  console.log(JSON.stringify({ shake: core.describe(shake), patch: file, ...r }, null, 2));
} else {
  console.log(`\nShake: "${payload.said}" on ${payload.route}\nPatch: ${file}\n\nVERDICT: ${r.verdict}${r.note ? ` (${r.note})` : ""}\n`);
  for (const x of r.files) {
    console.log(`  ${x.verdict.padEnd(5)}  ${x.file.replace("src/frontend/", "")}  [${x.fn}]\n         ${x.why}${x.via?.length ? `\n         nearest link: ${x.via.map(v => String(v).split("/").pop()).join(" -> ")}` : ""}`);
  }
  console.log("");
}
core.closeShake(shake);
process.exit(r.verdict === "BLOCK" ? 1 : 0);
