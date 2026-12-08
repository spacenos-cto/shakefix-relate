// npm run compare — the same questions on Relate (Cypher) and SQLite (recursive SQL), same inputs, same machine.
// 1. Correctness: scope, guard tests, gate verdicts on all 12 patches, silent victims must match exactly.
// 2. Cost: per-shake lifecycle, victim query, store load, and how much query code each needs.
// Inputs: web/data/demo.json (written by `npm run proof`), so both engines see identical data.
// SQLite runs twice: native (Node's built-in node:sqlite) and WASM (sql.js, SQLite's own Emscripten build),
// so the WASM-vs-WASM row compares like with like.
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import initSqlJs from "sql.js";
import { Graph, loadQueries } from "./db.mjs";
import { createCore, parseQueries } from "./core.mjs";
import { loadCodeGraph, loadSessions } from "./load.mjs";
import { parseDiff } from "./gate.mjs";

const RUNS = 25;
const data = JSON.parse(fs.readFileSync("web/data/demo.json", "utf8"));
const cypherText = fs.readFileSync("cypher/shakefix.cypher", "utf8");
const sqlText = fs.readFileSync("sql/shakefix.sql", "utf8");
const SQL = {};
{ let name = null, buf = []; for (const l of sqlText.split(/\r?\n/)) { const m = l.match(/^-- name: (\S+)/); if (m) { if (name) SQL[name] = buf.join("\n").trim(); name = m[1]; buf = []; } else if (name) buf.push(l); } if (name) SQL[name] = buf.join("\n").trim(); }
const p = data.payload, cg = data.codegraph;
const median = a => { const s = [...a].sort((x, y) => x - y); return Math.round(s[Math.floor(s.length / 2)] * 10) / 10; };
const time = fn => { const t = performance.now(); const r = fn(); return [r, performance.now() - t]; };

// ---------- SQLite side: one tiny adapter, two builds ----------
const SQLJS = await initSqlJs();
const MAKERS = {
  native: () => new DatabaseSync(":memory:"),
  wasm: () => {
    const db = new SQLJS.Database();
    const named = (q, p) => p ? Object.fromEntries(Object.entries(p).filter(([k]) => q.includes(":" + k)).map(([k, v]) => [":" + k, v])) : undefined;
    return {
      exec: q => db.exec(q),
      prepare: q => { const st = db.prepare(q); return {
        all: (...a) => {
          if (a.length === 1 && a[0] && typeof a[0] === "object" && !Array.isArray(a[0])) st.bind(named(q, a[0])); else if (a.length) st.bind(a);
          const out = []; while (st.step()) out.push(st.getAsObject()); st.reset(); return out;
        },
        get(p) { return this.all(p)[0]; },
        run: (...a) => { st.run(a); },
      }; },
      close: () => db.close(),
    };
  },
};
let mk = MAKERS.native;
function sqliteLoadCode(db) {
  db.exec(SQL.schema);
  db.exec("BEGIN");
  const ins = (q, rows, f) => { const st = db.prepare(q); for (const r of rows) st.run(...f(r)); };
  ins("INSERT INTO files VALUES (?, ?)", cg.nodes.File, r => [r.path, r.kind]);
  ins('INSERT INTO symbols VALUES (?, ?, ?, ?, ?)', cg.nodes.Symbol, r => [r.id, r.name, r.file, r.start, r.end]);
  const entry = Object.fromEntries(cg.rels.ENTRY.map(r => [r.from, r.to]));
  ins("INSERT INTO screens VALUES (?, ?, ?)", cg.nodes.Screen, r => [r.route, r.name, entry[r.route]]);
  for (const type of ["RENDERS", "USES", "CALLS_API", "HANDLED_BY", "CALLS_RPC", "OWNS"]) ins("INSERT INTO edges VALUES (?, ?, ?)", cg.rels[type], r => [r.from, r.to, type]);
  ins("INSERT INTO emits VALUES (?, ?)", cg.rels.EMITS, r => [r.from, r.to]);
  ins("INSERT INTO checks VALUES (?, ?)", cg.rels.CHECKS, r => [r.from, r.to]);
  ins("INSERT INTO visits VALUES (?, ?)", cg.rels.VISITS, r => [r.from, r.to]);
  db.exec("COMMIT");
}
function sqliteOpenShake() {
  const db = mk();
  sqliteLoadCode(db);
  const owner = db.prepare(SQL.owner_file).get({ owner: p.componentStack[0] });
  const scope = db.prepare(SQL.scope).all({ route: p.route, ownerFile: owner.file, element: p.element }).map(r => {
    const alsoOn = db.prepare(SQL.also_on).all({ file: r.file, route: p.route, style: r.kind === "style" ? 1 : 0 }).map(x => x.route);
    return { file: r.file, kind: r.kind, alsoOn };
  });
  const guards = db.prepare(SQL.guard_tests).all({ route: p.route, scopeFiles: JSON.stringify(scope.map(s => s.file)) }).map(r => r.test);
  const a = db.prepare("INSERT INTO shake_scope VALUES (?, ?, ?, ?)"); for (const s of scope) a.run(s.file, s.kind, s.alsoOn.join(","), s.alsoOn.length);
  const b = db.prepare("INSERT INTO shake_guards VALUES (?)"); for (const g of guards) b.run(g);
  return { db, scope, guards };
}
function sqliteTouches(db, diff) {
  const out = [];
  for (const f of parseDiff(diff)) {
    if (f.newFile) { out.push({ file: f.file, symbol: null, newFile: true }); continue; }
    const syms = db.prepare('SELECT id, start, "end" AS e FROM symbols WHERE file = ?').all(f.file);
    const seen = new Set();
    for (const line of f.lines) {
      const inner = syms.filter(s => s.start <= line && line <= s.e).sort((x, y) => (x.e - x.start) - (y.e - y.start))[0];
      const key = inner?.id ?? `${f.file}#`; if (seen.has(key)) continue; seen.add(key);
      out.push({ file: f.file, symbol: inner?.id ?? null, newFile: false });
    }
    if (!f.lines.length) out.push({ file: f.file, symbol: null, newFile: false });
  }
  return out;
}
function sqliteGate(shake, diff) {
  const rows = shake.db.prepare(SQL.gate).all({ touches: JSON.stringify(sqliteTouches(shake.db, diff)) });
  for (const r of rows) if (r.verdict === "BLOCK") r.via = shake.db.prepare(SQL.explain_block).get({ route: p.route, file: r.file })?.path?.split(" > ") ?? [];
  return rows;
}

// ---------- Relate side (the same portable core the proof uses) ----------
const core = createCore({ newGraph: () => new Graph(), queriesText: cypherText, codegraph: cg });

// ---------- Relate: answers + timings (once) ----------
for (const x of data.sessions) for (const st of x.steps) { st.lines = st.lines?.map(([productId, quantity]) => ({ productId, quantity })) ?? null; st.productId ??= null; st.apis = []; }
const Q = parseQueries(cypherText);
const vParams = { symbol: data.bugSymbols[0], shaker: data.shakerSession };
const diffs = ["P01", "P03", "P07"].map(id => data.patches.find(x => x.id === id).diff);
const R = core.openShake(p);
const relGateRows = data.patches.map(pt => core.checkPatch(R, pt.diff).files);
const [store, relLoadMs] = time(() => {
  const g = new Graph(); loadCodeGraph(g, cg); loadSessions(g, { sessions: data.sessions, catalog: data.catalog, builds: data.builds });
  g.run("UNWIND $ids AS id MATCH (b:Build {id: 'b2'}), (s:Symbol {id: id}) CREATE (b)-[:CHANGED {change: 'introduced'}]->(s)", { ids: data.bugSymbols });
  g.run("UNWIND $ids AS id MATCH (b:Build {id: 'b3'}), (s:Symbol {id: id}) CREATE (b)-[:CHANGED {change: 'fixed'}]->(s)", { ids: data.fixSymbols });
  return g;
});
const rv = store.run(Q.silent_victims, vParams);
core.closeShake(core.openShake(p));
const relLife = [], relGate = [], relV = [];
for (let i = 0; i < RUNS; i++) {
  const t = performance.now(); const r = core.openShake({ ...p, shakeId: `c${i}` }); const t1 = performance.now();
  for (const d of diffs) core.checkPatch(r, d); const t2 = performance.now(); core.closeShake(r); relLife.push(performance.now() - t); relGate.push((t2 - t1) / diffs.length);
}
for (let i = 0; i < 7; i++) relV.push(time(() => store.run(Q.silent_victims, vParams))[1]);
const relate = { perShakeLifecycle: median(relLife), gateOnePatch: median(relGate), silentVictimQuery: median(relV), storeLoad: Math.round(relLoadMs) };

// ---------- SQLite, native and WASM: same checks, same timings ----------
const norm = sc => JSON.stringify(sc.map(x => ({ file: x.file, alsoOn: [...x.alsoOn].sort() })).sort((a, b) => a.file.localeCompare(b.file)));
const setOf = rows => JSON.stringify(rows.map(r => r.session).sort());
function runSqlite(kind) {
  mk = MAKERS[kind];
  const S = sqliteOpenShake(), checks = [];
  checks.push({ what: "scope (files + other screens)", same: norm(R.scope) === norm(S.scope) });
  checks.push({ what: "guard tests", same: JSON.stringify([...R.guardTests].sort()) === JSON.stringify([...S.guards].sort()) });
  let gateSame = 0, viaSame = 0, blocks = 0;
  data.patches.forEach((pt, k) => {
    const r = relGateRows[k], q = sqliteGate(S, pt.diff);
    if (JSON.stringify(r.map(x => [x.file, x.fn, x.verdict])) === JSON.stringify(q.map(x => [x.file, x.fn, x.verdict]))) gateSame++;
    for (const [i, x] of r.entries()) if (x.verdict === "BLOCK" && !x.why.startsWith("edits")) { blocks++; if ((x.via?.length ?? 0) === (q[i]?.via?.length ?? 0)) viaSame++; }
  });
  checks.push({ what: `gate verdicts on 12 patches (${gateSame}/12 identical)`, same: gateSame === data.patches.length });
  checks.push({ what: `blocked-file explanation (${viaSame}/${blocks} same shortest-path length)`, same: viaSame === blocks });
  S.db.close();
  const [sdb, loadMs] = time(() => {
    const db = mk(); sqliteLoadCode(db); db.exec(SQL.runtime_schema); db.exec("BEGIN");
    const b = db.prepare("INSERT INTO builds VALUES (?, ?)"); for (const x of data.builds) b.run(x.id, x.deployedAt);
    const c = db.prepare("INSERT INTO changed VALUES (?, ?, ?)"); for (const id of data.bugSymbols) c.run("b2", id, "introduced"); for (const id of data.fixSymbols) c.run("b3", id, "fixed");
    const pr = db.prepare("INSERT INTO products VALUES (?, ?, ?)"); for (const x of data.catalog) pr.run(x.id, x.units, x.nanos);
    const se = db.prepare("INSERT INTO sessions VALUES (?, ?, ?)"), st = db.prepare("INSERT INTO steps VALUES (?, ?, ?, ?)"), sh = db.prepare("INSERT INTO showed VALUES (?, ?, ?, ?)");
    for (const x of data.sessions) { se.run(x.id, x.user, x.build); for (const y of x.steps) { st.run(x.id, y.i, y.route, y.t); for (const l of y.lines ?? []) sh.run(x.id, y.i, l.productId, l.quantity); if (y.productId) sh.run(x.id, y.i, y.productId, 1); } }
    db.exec("COMMIT"); return db;
  });
  const sv = sdb.prepare(SQL.silent_victims).all(vParams);
  checks.push({ what: `silent-victim candidates (${rv.length} vs ${sv.length})`, same: setOf(rv) === setOf(sv) });
  sqliteOpenShake().db.close();
  const life = [], gate = [], v = [];
  for (let i = 0; i < RUNS; i++) {
    const t = performance.now(); const x = sqliteOpenShake(); const u1 = performance.now();
    for (const d of diffs) sqliteGate(x, d); const u2 = performance.now(); x.db.close(); life.push(performance.now() - t); gate.push((u2 - u1) / diffs.length);
  }
  for (let i = 0; i < 7; i++) v.push(time(() => sdb.prepare(SQL.silent_victims).all(vParams))[1]);
  sdb.close();
  return { checks, allSame: checks.every(c => c.same), perShakeLifecycle: median(life), gateOnePatch: median(gate), silentVictimQuery: median(v), storeLoad: Math.round(loadMs) };
}
const native = runSqlite("native"), wasm = runSqlite("wasm");

const codeLines = (text, names, comment) => names.map(n => text[n]).join("\n").split(/\r?\n/).filter(l => l.trim() && !l.trim().startsWith(comment)).length;
const C = loadQueries("cypher/shakefix.cypher");
const out = {
  machine: `Node ${process.version}; Relate 1.5.0 as WASM; SQLite ${new DatabaseSync(":memory:").prepare("select sqlite_version() v").get().v} native (node:sqlite) and 3.49.1 as WASM (sql.js 1.13.0)`,
  sameAnswers: { sqliteNative: native.checks, sqliteWasm: wasm.checks, all: native.allSame && wasm.allSame },
  timingsMs: Object.fromEntries(["perShakeLifecycle", "gateOnePatch", "silentVictimQuery", "storeLoad"].map(k => [k, { relateWasm: relate[k], sqliteWasm: wasm[k], sqliteNative: native[k] }])),
  timingNotes: { perShakeLifecycle: `open in-memory DB + load code layer + scope + gate 3 patches + close, median of ${RUNS}`, gateOnePatch: "includes the shortest-path explanation for blocked files", silentVictimQuery: "median of 7; 4,000 sessions, 41,611 steps", storeLoad: "code layer + all sessions, once" },
  queryCodeLines: {
    cypher: codeLines(C, ["owner_file", "scope", "guard_tests", "gate", "explain_block", "silent_victims"], "//"),
    sql: codeLines(SQL, ["owner_file", "scope", "also_on", "guard_tests", "gate", "explain_block", "silent_victims"], "--"),
    sqlSchema: codeLines(SQL, ["schema", "runtime_schema"], "--"),
    note: "Counted as non-blank, non-comment lines. Cypher needs no schema; SQL needs table definitions and runs also_on once per scope file from JavaScript. Shortest path is one clause in Cypher (ANY SHORTEST) and 12 lines of recursive SQL.",
  },
  notCompared: [
    "Fix precedent: Relate does vector search + traversal in one Cypher statement; core SQLite has no vector index (it needs an extension such as sqlite-vec, not in sql.js by default).",
  ],
};
fs.writeFileSync("results/compare-sqlite.json", JSON.stringify(out, null, 2) + "\n");
for (const [k, r] of [["native", native], ["wasm", wasm]]) for (const c of r.checks) console.log(`${c.same ? "SAME" : "DIFF"}  [sqlite ${k}] ${c.what}`);
console.log("                     relate(wasm)  sqlite(wasm)  sqlite(native)   ms");
for (const [k, v] of Object.entries(out.timingsMs)) console.log(`${k.padEnd(20)} ${String(v.relateWasm).padStart(10)} ${String(v.sqliteWasm).padStart(13)} ${String(v.sqliteNative).padStart(14)}`);
console.log(`query lines: cypher ${out.queryCodeLines.cypher}, sql ${out.queryCodeLines.sql} + ${out.queryCodeLines.sqlSchema} schema`);
process.exit(out.sameAnswers.all ? 0 : 1);
