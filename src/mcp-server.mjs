// MCP server (stdio, JSON-RPC 2.0, no SDK) that lets a coding agent ask the Relate graph before and
// after it writes a fix. The agent PROPOSES; these tools DECIDE; HOLD goes to a human.
//   claude mcp add shakefix-relate -- node src/mcp-server.mjs      (or see .mcp.json)
import fs from "node:fs";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { setup } from "./setup.mjs";
import { buildCodeGraph } from "./codegraph.mjs";
import { Graph } from "./db.mjs";
import { createCore } from "./core.mjs";

// Node host: reads files, then hands plain JSON to the portable core (src/core.mjs).
process.chdir(fileURLToPath(new URL("..", import.meta.url))); // repo root, whatever folder the agent started us in
setup({ quiet: true });
const core = createCore({ newGraph: () => new Graph(), codegraph: buildCodeGraph(),
  queriesText: fs.readFileSync(new URL("../cypher/shakefix.cypher", import.meta.url), "utf8") });
let shake = null;
const RULES = ["Change only files in scope. Files with alsoOn screens need human approval (HOLD).",
  "Add a NEW regression test under src/frontend/cypress/e2e/. Never edit or delete a guard test.",
  "Anything else is BLOCKED; call check_patch before proposing."];
function openShake(payload) {
  if (shake) core.closeShake(shake);
  shake = core.openShake(payload);
  return { ...core.describe(shake), route: payload.route, rules: RULES };
}
const ensure = () => { if (!shake) openShake(JSON.parse(fs.readFileSync("results/shake-1.payload.json", "utf8"))); };

const TOOLS = [
  { name: "shake_scope", description: "Open the per-shake graph for a shake and return the files a fix may touch (render path from the screen the user saw to the component they pointed at), which other screens share each file, and the guard tests. Call this FIRST.",
    inputSchema: { type: "object", properties: {
      payloadFile: { type: "string", description: "Path to a shake payload JSON (default: results/shake-1.payload.json)" } } },
    run: a => openShake(JSON.parse(fs.readFileSync(a.payloadFile ?? "results/shake-1.payload.json", "utf8"))) },
  { name: "check_patch", description: "Gate a unified diff against the open shake. Returns ALLOW / HOLD / BLOCK per file and function with the reason and, for blocked files, the nearest link from the screen.",
    inputSchema: { type: "object", properties: { diff: { type: "string" } }, required: ["diff"] },
    run: a => { ensure(); return core.checkPatch(shake, a.diff); } },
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
