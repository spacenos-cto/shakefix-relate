// MCP server (stdio, JSON-RPC 2.0, no SDK) that lets a coding agent ask the Relate graph before and
// after it writes a fix. The agent PROPOSES; these tools DECIDE; HOLD goes to a human.
//   claude mcp add shakefix-relate -- node src/mcp-server.mjs      (or see .mcp.json)   -> the Astronomy Shop demo
//   claude mcp add shakefix -- npx github:spacenos-cto/shakefix-relate mcp               -> YOUR repo (the folder it starts in)
// Repo mode (SHAKEFIX_REPO set, which `shakefix mcp` does): scans that repo with src/scan.mjs; the agent names the bug
// with shake_scope {screen, component}. Demo mode (no SHAKEFIX_REPO): the measured shake-1 on the Astronomy Shop.
import fs from "node:fs";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { setup } from "./setup.mjs";
import { buildCodeGraph } from "./codegraph.mjs";
import { Graph } from "./db.mjs";
import { createCore, parseQueries } from "./core.mjs";
import { scanApp } from "./scan.mjs";
import { loadCodeGraph } from "./load.mjs";
import path from "node:path";

// Node host: reads files, then hands plain JSON to the portable core (src/core.mjs).
const REPO = process.env.SHAKEFIX_REPO ? path.resolve(process.env.SHAKEFIX_REPO) : null;
const QTEXT = fs.readFileSync(new URL("../cypher/shakefix.cypher", import.meta.url), "utf8");
if (!REPO) { process.chdir(fileURLToPath(new URL("..", import.meta.url))); setup({ quiet: true }); } // demo: this repo's root
const codegraphFor = (exclude = []) => REPO ? scanApp({ repoRoot: REPO, excludeFiles: exclude }).codegraph : buildCodeGraph();
let core = createCore({ newGraph: () => new Graph(), codegraph: codegraphFor(), queriesText: QTEXT });
let shake = null;
const RULES = ["Change only files in scope. Files with alsoOn screens need human approval (HOLD).",
  "Add a NEW regression test file. Never edit or delete a guard test.",
  "Anything else is BLOCKED; call check_patch before proposing."];
function openShake(payload) {
  if (shake) core.closeShake(shake);
  shake = core.openShake(payload);
  return { ...core.describe(shake), route: payload.route, rules: RULES };
}
const ensure = () => { if (shake) return; if (REPO) throw new Error("Call shake_scope first with the screen and component of the bug."); openShake(JSON.parse(fs.readFileSync("results/shake-1.payload.json", "utf8"))); };
function payloadOf(a) {
  if (!REPO) return JSON.parse(fs.readFileSync(a.payloadFile ?? "results/shake-1.payload.json", "utf8"));
  if (!a.screen || !a.component) throw new Error("shake_scope needs screen (a route like /cart) and component (a component name or file path)");
  const p = { shakeId: "agent", route: a.screen, element: a.element, said: a.said ?? "" };
  if (/[/.]/.test(a.component)) { const f = codegraphFor().nodes.File.find(x => x.path === a.component || x.path.endsWith("/" + a.component)); if (!f) throw new Error(`no file matching ${a.component}`); p.ownerFile = f.path; }
  else p.componentStack = [a.component];
  return p;
}
function graphOnly() { const g = new Graph(); loadCodeGraph(g, codegraphFor()); return g; }

const TOOLS = [
  { name: "shake_scope", description: "Open the per-shake graph for a shake and return the files a fix may touch (render path from the screen the user saw to the component they pointed at), which other screens share each file, and the guard tests. Call this FIRST.",
    inputSchema: { type: "object", properties: {
      screen: { type: "string", description: "Route of the screen where the bug shows, e.g. /cart (repo mode)" },
      component: { type: "string", description: "Component name (e.g. CartItem) or file path that draws the wrong thing (repo mode)" },
      element: { type: "string", description: "Optional data-testid / data-cy of the wrong element" },
      payloadFile: { type: "string", description: "Demo mode: path to a shake payload JSON (default: results/shake-1.payload.json)" } } },
    run: a => openShake(payloadOf(a)) },
  { name: "check_patch", description: "Gate a unified diff against the open shake. Returns ALLOW / HOLD / BLOCK per file and function with the reason and, for blocked files, the nearest link from the screen.",
    inputSchema: { type: "object", properties: { diff: { type: "string" } }, required: ["diff"] },
    run: a => { ensure();
      if (REPO) { // re-read the app as it was before this patch: files the patch adds never count as existing guard tests
        const added = [...a.diff.matchAll(/^--- \/dev\/null\r?\n\+\+\+ b\/(.+?)\r?$/gm)].map(m => m[1].trim());
        core = createCore({ newGraph: () => new Graph(), codegraph: codegraphFor(added), queriesText: QTEXT });
        openShake(shake.payload);
      }
      return core.checkPatch(shake, a.diff); } },
  { name: "list_screens", description: "List the app's screens (routes), the file that draws each, and the tests that visit it. Use it to find the screen for shake_scope.",
    inputSchema: { type: "object", properties: {} },
    run: () => { const cg = codegraphFor(); return cg.nodes.Screen.map(s => ({ route: s.route, file: s.file, tests: cg.rels.VISITS.filter(v => v.to === s.route).map(v => v.from) })); } },
  { name: "blast_radius", description: "For files you are about to change: which screens draw or use them and which tests cover those screens. No shake needed.",
    inputSchema: { type: "object", properties: { files: { type: "array", items: { type: "string" } } }, required: ["files"] },
    run: a => { const g = graphOnly(); try { return g.run(parseQueries(QTEXT).blast_radius, { files: a.files }); } finally { g.close(); } } },
  { name: "cypher_read", description: "Run a read-only Cypher query on the open per-shake graph (labels: Shake, Screen, Element, File, Symbol, Test, ApiRoute, Service).",
    inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
    run: a => { if (/\b(CREATE|MERGE|DELETE|SET|REMOVE|DROP|LOAD)\b/i.test(a.query)) throw new Error("read-only: writes are not allowed");
      ensure(); return shake.graph.run(a.query).slice(0, 200); } },
  { name: "close_shake", description: "Close the case: the per-shake graph is dropped.",
    inputSchema: { type: "object", properties: {} },
    run: () => { if (shake) { core.closeShake(shake); shake = null; } return { closed: true }; } },
];

const send = msg => process.stdout.write(JSON.stringify(msg) + "\n");
const rl = readline.createInterface({ input: process.stdin });
rl.on("line", line => {
  let req;
  try { req = JSON.parse(line); } catch { return; }
  const { id, method, params } = req;
  if (id === undefined) return; // notifications
  try {
    if (method === "initialize") return send({ jsonrpc: "2.0", id, result: { protocolVersion: params?.protocolVersion ?? "2025-06-18",
      capabilities: { tools: {} }, serverInfo: { name: "shakefix-relate", version: "1.0.0" } } });
    if (method === "ping") return send({ jsonrpc: "2.0", id, result: {} });
    if (method === "tools/list") return send({ jsonrpc: "2.0", id, result: { tools: TOOLS.map(({ run, ...t }) => t) } });
    if (method === "tools/call") {
      const tool = TOOLS.find(t => t.name === params.name);
      if (!tool) throw new Error(`unknown tool ${params.name}`);
      try {
        const out = tool.run(params.arguments ?? {});
        return send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify(out, null, 2) }] } });
      } catch (e) {
        return send({ jsonrpc: "2.0", id, result: { isError: true, content: [{ type: "text", text: e.message }] } });
      }
    }
    send({ jsonrpc: "2.0", id, error: { code: -32601, message: `method not found: ${method}` } });
  } catch (e) {
    send({ jsonrpc: "2.0", id, error: { code: -32603, message: e.message } });
  }
});
