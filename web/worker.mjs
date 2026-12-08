// Web Worker: loads the RUNTIME layer (4,000 sessions) into its own Relate WASM graph and runs the
// silent-victim query, so the page never freezes. Same loaders and Cypher as `npm run proof`.
import init, { RelateDb } from "https://cdn.jsdelivr.net/npm/@relate/relate-wasm@1.5.0/relate.js";
import { loadCodeGraph, loadSessions } from "../src/load.mjs";

class Graph {
  constructor() { this.db = new RelateDb(); this.count = 0; }
  run(query, params = null) {
    const env = JSON.parse(this.db.execute(query, params ? JSON.stringify(params) : null));
    if (env.error) throw new Error(env.error);
    this.count++;
    return env.rows;
  }
}

self.onmessage = async ({ data: msg }) => {
  try {
    const { data, Q } = msg;
    await init();
    const g = new Graph();
    loadCodeGraph(g, data.codegraph);
    for (const s of data.sessions) for (const st of s.steps) {
      st.lines = st.lines?.map(([productId, quantity]) => ({ productId, quantity })) ?? null;
      st.productId ??= null; st.apis = [];
    }
    const chunk = 250, total = data.sessions.length;
    for (let i = 0; i < total; i += chunk) {
      loadSessions(g, { sessions: data.sessions.slice(i, i + chunk), catalog: i === 0 ? data.catalog : [], builds: i === 0 ? data.builds : [] });
      self.postMessage({ type: "progress", done: Math.min(i + chunk, total), total });
    }
    g.run("UNWIND $ids AS id MATCH (b:Build {id: 'b2'}), (s:Symbol {id: id}) CREATE (b)-[:CHANGED {change: 'introduced'}]->(s)", { ids: data.bugSymbols });
    g.run("UNWIND $ids AS id MATCH (b:Build {id: 'b3'}), (s:Symbol {id: id}) CREATE (b)-[:CHANGED {change: 'fixed'}]->(s)", { ids: data.fixSymbols });
    const t = performance.now();
    const cand = g.run(Q.silent_victims, { symbol: data.bugSymbols[0], shaker: data.shakerSession });
    const ms = Math.round(performance.now() - t);
    const lines = g.run(Q.victim_lines, { sessions: cand.map(c => c.session), route: data.payload.route });
    // replay: the fix's expression (= upstream) vs the buggy one, as in src/oracle.mjs
    const show = (u, n) => (u + n / 1e9).toFixed(2);
    const wrong = new Map();
    for (const l of lines) {
      const tn = l.nanos * l.quantity;
      const good = show(l.units * l.quantity + Math.floor(tn / 1e9), tn % 1e9), bad = show(l.units * l.quantity + Math.ceil(tn / 1e9), tn % 1e9);
      if (good !== bad && !wrong.has(l.session)) wrong.set(l.session, { good, bad, quantity: l.quantity, product: l.product });
    }
    const confirmed = cand.filter(c => wrong.has(c.session)).map(c => ({ ...c, ...wrong.get(c.session) }));
    const rels = g.run("MATCH ()-[r]->() RETURN count(r) AS n")[0].n;
    self.postMessage({ type: "done", ms, candidates: cand.length, confirmed, rels, statements: g.count });
  } catch (e) {
    self.postMessage({ type: "error", message: e.message });
  }
};
