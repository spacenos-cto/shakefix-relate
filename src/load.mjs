// Loaders shared by Node (proof.mjs) and the browser view (web/). Only g.run(cypher, params) is used,
// so the same statements run on Relate WASM in both places. No Node imports in this file.

// Cypher that loads the code layer (UNWIND over parameter lists: one statement per label/type).
export function loadCodeGraph(g, cg) {
  const { nodes: n, rels: r } = cg;
  for (const [label, prop] of [["File", "path"], ["Symbol", "id"]]) {
    g.run(`CREATE INDEX ${label.toLowerCase()}_${prop} IF NOT EXISTS FOR (n:${label}) ON (n.${prop})`);
  }
  g.run("UNWIND $rows AS x CREATE (:File {path: x.path, kind: x.kind})", { rows: n.File });
  g.run("UNWIND $rows AS x CREATE (:Symbol {id: x.id, name: x.name, file: x.file, start: x.start, end: x.end})", { rows: n.Symbol });
  g.run("UNWIND $rows AS x CREATE (:Screen {route: x.route, name: x.name})", { rows: n.Screen });
  g.run("UNWIND $rows AS x CREATE (:Element {cy: x.cy})", { rows: n.Element });
  g.run("UNWIND $rows AS x CREATE (:Test {file: x.file, name: x.name})", { rows: n.Test });
  g.run("UNWIND $rows AS x CREATE (:ApiRoute {path: x.path})", { rows: n.ApiRoute });
  g.run("UNWIND $rows AS x CREATE (:Service {name: x.name})", { rows: n.Service });
  const link = (type, a, ak, b, bk, rows) => g.run(
    `UNWIND $rows AS x MATCH (a:${a} {${ak}: x.from}), (b:${b} {${bk}: x.to}) CREATE (a)-[:${type}]->(b)`, { rows });
  link("ENTRY", "Screen", "route", "File", "path", r.ENTRY);
  link("WRAPS", "File", "path", "File", "path", r.WRAPS);
  link("RENDERS", "File", "path", "File", "path", r.RENDERS);
  link("USES", "File", "path", "File", "path", r.USES);
  link("IN", "Symbol", "id", "File", "path", r.IN);
  link("EMITS", "File", "path", "Element", "cy", r.EMITS);
  link("CHECKS", "Test", "file", "Element", "cy", r.CHECKS);
  link("VISITS", "Test", "file", "Screen", "route", r.VISITS);
  link("CALLS_API", "File", "path", "ApiRoute", "path", r.CALLS_API);
  link("HANDLED_BY", "ApiRoute", "path", "File", "path", r.HANDLED_BY);
  link("CALLS_RPC", "File", "path", "Service", "name", r.CALLS_RPC);
  link("OWNS", "Service", "name", "File", "path", r.OWNS);
}

// Runtime layer into Relate: Build, Session, Step (NEXT chain), Product, SHOWED {quantity}.
export function loadSessions(g, { sessions, catalog, builds }) {
  for (const [label, prop] of [["Session", "id"], ["Step", "id"], ["Product", "id"], ["Build", "id"]]) {
    g.run(`CREATE INDEX ${label.toLowerCase()}_${prop} IF NOT EXISTS FOR (n:${label}) ON (n.${prop})`);
  }
  g.run("UNWIND $rows AS x CREATE (:Product {id: x.id, name: x.name, units: x.units, nanos: x.nanos})", { rows: catalog });
  g.run("UNWIND $rows AS x CREATE (:Build {id: x.id, label: x.label, deployedAt: x.deployedAt})", { rows: builds });
  const chunk = 500;
  for (let i = 0; i < sessions.length; i += chunk) {
    const part = sessions.slice(i, i + chunk);
    g.run(`UNWIND $rows AS x MATCH (b:Build {id: x.build})
           CREATE (s:Session {id: x.id, user: x.user, startH: x.startH, endH: x.endH})-[:RAN]->(b)`,
      { rows: part.map(s => ({ id: s.id, user: s.user, startH: s.startH, endH: s.endH, build: s.build })) });
    const steps = part.flatMap(s => s.steps.map(st => ({ sid: s.id, id: `${s.id}:${st.i}`, i: st.i, route: st.route, t: st.t, apis: st.apis })));
    g.run(`UNWIND $rows AS x MATCH (s:Session {id: x.sid}), (sc:Screen {route: x.route})
           CREATE (s)-[:STEP]->(st:Step {id: x.id, i: x.i, t: x.t, apis: x.apis})-[:ON]->(sc)`, { rows: steps });
    g.run(`UNWIND $rows AS x MATCH (a:Step {id: x.a}), (b:Step {id: x.b}) CREATE (a)-[:NEXT]->(b)`,
      { rows: part.flatMap(s => s.steps.slice(1).map(st => ({ a: `${s.id}:${st.i - 1}`, b: `${s.id}:${st.i}` }))) });
    const shows = part.flatMap(s => s.steps.flatMap(st => [
      ...(st.lines ?? []).map(l => ({ step: `${s.id}:${st.i}`, pid: l.productId, q: l.quantity })),
      ...(st.productId ? [{ step: `${s.id}:${st.i}`, pid: st.productId, q: 1 }] : []),
    ]));
    g.run(`UNWIND $rows AS x MATCH (st:Step {id: x.step}), (p:Product {id: x.pid}) CREATE (st)-[:SHOWED {quantity: x.q}]->(p)`, { rows: shows });
  }
}
