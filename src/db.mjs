// Thin wrapper over Relate's official WASM build (@relate/relate-wasm).
// The same engine runs in the browser (web/) and here in Node: no native build, no server.
import { initSync, RelateDb } from "@relate/relate-wasm";
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
let ready = false;
function init() {
  if (ready) return;
  const wasmPath = require.resolve("@relate/relate-wasm/relate_bg.wasm");
  initSync({ module: fs.readFileSync(wasmPath) });
  ready = true;
}
export class Graph {
  constructor() { init(); this.db = new RelateDb(); this.log = []; }
  run(query, params = null) {
    const env = JSON.parse(this.db.execute(query, params ? JSON.stringify(params) : null));
    if (env.error) throw new Error(`Relate: ${env.error}\n--- query ---\n${query}`);
    this.log.push({ query, params, ms: env.elapsed_ms, rows: env.rows.length });
    return env.rows;
  }
  script(text) {
    const outs = this.db.executeScript(text, null).map(s => JSON.parse(s));
    for (const e of outs) if (e.error) throw new Error(`Relate script: ${e.error}`);
    return outs;
  }
  close() { this.db.free(); }
}
// Named queries live in cypher/*.cypher, separated by lines "// name: <id>".
export function loadQueries(file) {
  const text = fs.readFileSync(file, "utf8");
  const out = {};
  let name = null, buf = [];
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\/\/ name: (\S+)/);
    if (m) { if (name) out[name] = buf.join("\n").trim(); name = m[1]; buf = []; }
    else if (name) buf.push(line);
  }
  if (name) out[name] = buf.join("\n").trim();
  return out;
}
