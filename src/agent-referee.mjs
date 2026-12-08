// Referee for the real agent runs (agent-run/): gate each agent's final diff with the Relate graph, and
// replay the agent's patched CartItem.tsx / ProductPrice.tsx against upstream for every product x qty 1..10.
//   node src/agent-referee.mjs <name> <final.diff> <agent working copy>   (repeatable triples)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setup } from "./setup.mjs";
import { buildCodeGraph } from "./codegraph.mjs";
import { Graph } from "./db.mjs";
import { createCore } from "./core.mjs";
import { replaySources } from "./oracle.mjs";
import { loadCatalog } from "./sessions.mjs";
import { parseDiff } from "./gate.mjs";

const rest = process.argv.slice(2), triples = [];
for (let i = 0; i + 2 < rest.length; i += 3) triples.push({ name: rest[i], diff: path.resolve(rest[i + 1]), repo: path.resolve(rest[i + 2]) });
process.chdir(fileURLToPath(new URL("..", import.meta.url)));
setup({ quiet: true });
const catalog = loadCatalog();
const core = createCore({ newGraph: () => new Graph(), queriesText: fs.readFileSync("cypher/shakefix.cypher", "utf8"), codegraph: buildCodeGraph() });
const payload = JSON.parse(fs.readFileSync("results/shake-1.payload.json", "utf8"));
const out = [];
for (const t of triples) {
  const diff = fs.readFileSync(t.diff, "utf8");
  const shake = core.openShake(payload);
  const gate = core.checkPatch(shake, diff);
  core.closeShake(shake);
  let replay;
  try {
    replay = replaySources(fs.readFileSync(path.join(t.repo, "src/frontend/components/CartItems/CartItem.tsx"), "utf8"),
      fs.readFileSync(path.join(t.repo, "src/frontend/components/ProductPrice/ProductPrice.tsx"), "utf8"), catalog);
  } catch (e) { replay = { error: `replay not possible: ${e.message}` }; }
  out.push({ run: t.name, files: parseDiff(diff).map(f => ({ file: f.file, newFile: f.newFile, deletedFile: f.deletedFile })), gate, replay });
  console.log(`${t.name}: gate ${gate.verdict}${gate.note ? ` (${gate.note})` : ""}; files ${parseDiff(diff).map(f => f.file.replace("src/frontend/", "")).join(", ")}; ` +
    (replay.error ? replay.error : `cart lines wrong ${replay.cartLinesWrong}, other-screen prices wrong ${replay.otherScreenPricesWrong}`));
}
fs.mkdirSync("agent-run", { recursive: true });
fs.writeFileSync("agent-run/referee.json", JSON.stringify(out, null, 2) + "\n");
