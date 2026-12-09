// PORTABLE CORE. Plain JSON in, plain JSON out. No filesystem, no server, no Node-only imports:
// runs anywhere Relate's WASM build runs (Node, browser, a serverless function such as Atlassian Forge).
//
// The host supplies three things:
//   newGraph()   -> an object with run(cypher, params) -> rows   (e.g. a wrapper over @relate/relate-wasm RelateDb)
//   queriesText  -> the contents of cypher/shakefix.cypher        (bundle it as a string)
//   codegraph    -> the code layer as JSON ({nodes, rels}, from src/codegraph.mjs, built once per app version)
//
// API:
//   const core = createCore({ newGraph, queriesText, codegraph });
//   const shake = core.openShake(payload)            -> { shakeId, ownerFile, scope[], guardTests[] }
//   core.checkPatch(shake, diffText)                 -> { verdict, note, files[] }
//   core.findSilentVictims(storeGraph, {...})        -> { candidates[] }  (storeGraph holds the runtime layer)
//   core.closeShake(shake)                           -> drops the throwaway graph
import { loadCodeGraph } from "./load.mjs";
import { checkPatch as gate, isTestFile } from "./gate.mjs";

export function parseQueries(text) {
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

// payload: { shakeId, session, build, route, element, componentStack: [owner, ...parents], said, at }
//   or, when the component file is already known: { shakeId, route, element, ownerFile, ... }
export function createCore({ newGraph, queriesText, codegraph }) {
  const Q = parseQueries(queriesText);

  function openShake(payload) {
    payload = { ...payload, element: payload.element ?? "(not given)" };
    for (const k of ["shakeId", "route", "element"]) if (payload?.[k] == null) throw new Error(`shake payload needs "${k}"`);
    if (!payload.componentStack && !payload.ownerFile) throw new Error('shake payload needs "componentStack" or "ownerFile"');
    const g = newGraph(); // one throwaway graph per shake
    loadCodeGraph(g, codegraph);
    g.run("MERGE (:Element {cy: $cy})", { cy: payload.element }); // element is optional: the shake still anchors to its screen
    const [owner] = payload.ownerFile ? [{ file: payload.ownerFile }] : g.run(Q.owner_file, { owner: payload.componentStack[0] });
    if (!owner) throw new Error(`No component named ${payload.componentStack[0]} in the code graph`);
    const scope = g.run(Q.scope, { route: payload.route, ownerFile: owner.file, element: payload.element });
    const guards = g.run(Q.guard_tests, { route: payload.route, scopeFiles: scope.map(s => s.file) });
    g.run(Q.make_shake_graph, { session: null, build: null, said: "", at: 0, ...payload, scope, guards: guards.map(x => x.test) });
    return { graph: g, payload, shakeId: payload.shakeId, ownerFile: owner.file, scope, guardTests: guards.map(x => x.test) };
  }

  function checkPatch(shake, diff) {
    const r = gate(shake.graph, Q, { shakeId: shake.shakeId, route: shake.payload.route, diff });
    return { verdict: r.verdict, note: r.note, files: r.rows };
  }

  // Gate a change described as files (e.g. a real commit's file list) instead of a unified diff.
  function checkFiles(shake, files) {
    const touches = files.map(f => ({ file: f.file, symbol: null, newFile: !!f.newFile, isTest: !!f.newFile && isTestFile(f.file) }));
    const rows = shake.graph.run(Q.gate, { shakeId: shake.shakeId, touches });
    for (const r of rows) if (r.verdict === "BLOCK" && !r.why.startsWith("edits")) {
      const [e] = shake.graph.run(Q.explain_block, { route: shake.payload.route, file: r.file });
      r.via = e?.via ?? [];
    }
    const verdict = rows.some(r => r.verdict === "BLOCK") ? "BLOCK" : rows.some(r => r.verdict === "HOLD") ? "HOLD" : "ALLOW";
    return { verdict, files: rows };
  }

  function findSilentVictims(store, { symbol, shaker }) {
    return { candidates: store.run(Q.silent_victims, { symbol, shaker }) };
  }

  function closeShake(shake) { shake.graph.close?.(); shake.graph = null; return { closed: true }; }

  const describe = s => ({ shakeId: s.shakeId, ownerFile: s.ownerFile, scope: s.scope, guardTests: s.guardTests });
  return { Q, openShake, checkPatch, checkFiles, findSilentVictims, closeShake, describe };
}
