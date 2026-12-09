// npm run proof  — rebuilds every number in results/RESULTS.md from scratch (about 30 seconds).
//   1. fetch the real Astronomy Shop (pinned) and inject one bug
//   2. CODE layer (static analysis) + RUNTIME layer (sessions) into Relate
//   3. one shake -> throwaway per-shake graph -> scope gate over 12 candidate patches
//   4. silent victims: graph vs ground truth vs two no-graph baselines
//   5. fix precedent: vector + traversal over the demo's real past fixes
import fs from "node:fs";
import path from "node:path";
import { setup, DEMO_SHA, DEMO_TAG, BUG_FILE } from "./setup.mjs";
import { buildCodeGraph } from "./codegraph.mjs";
import { scanApp } from "./scan.mjs";
import { DEMO_DIR } from "./setup.mjs";
import { simulateSessions, loadCatalog, TIMELINE } from "./sessions.mjs";
import { loadCodeGraph, loadSessions } from "./load.mjs";
import { Graph, loadQueries } from "./db.mjs";
import { groundTruth, loadOracle, replayCandidate } from "./oracle.mjs";
import { checkPatch, parseDiff, toTouches } from "./gate.mjs";
import { exportCypher } from "./export.mjs";
import { createCore } from "./core.mjs";
import { loadPrecedents, embed } from "./precedent.mjs";
import { CANDIDATES } from "../fixtures/candidates.mjs";

const SEED = 20261211, COUNT = 4000;
const FIX_DELAY_S = 24 * 60 + 51; // ShakeFix's measured shake -> fix-live time (GitLab entry, case #14)
const SHAKE = { id: "shake-1", route: "/cart", element: "ProductPrice", productId: "66VCHSJNUP",
  componentStack: ["CartItem", "CartItems", "CartDetail", "Cart"] };
const Q = loadQueries("cypher/shakefix.cypher");
const out = { meta: {}, shake: {}, gate: {}, victims: {}, precedent: {} };
const clock = s => { const d = Math.floor(s / 86400) + 1, h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60); return `day ${d} ${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`; };
const pct = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : 0);
const log = (...a) => console.log(...a);
const t0 = Date.now();

// ---------- 1. app under test ----------
setup({ quiet: true });
log(`1. Astronomy Shop ${DEMO_TAG} @ ${DEMO_SHA.slice(0, 7)}; bug injected in ${BUG_FILE}`);
// SHAKEFIX_SCANNER=1: use the generic any-repo scanner instead of the hand-tuned shop builder; outputs go to results/scanner/
const SCAN = process.env.SHAKEFIX_SCANNER === "1";
const cg = SCAN ? scanApp({ repoRoot: DEMO_DIR }).codegraph : buildCodeGraph();
if (SCAN) { fs.mkdirSync("results/scanner", { recursive: true }); const w = fs.writeFileSync; const to = p => /^(results|web)[\/]/.test(String(p)) ? path.join("results/scanner", path.basename(String(p))) : p; fs.writeFileSync = (p, d, ...r) => w(to(p), d, ...r); const c = fs.copyFileSync; fs.copyFileSync = (a, b) => c(a, to(b)); }
const catalog = loadCatalog();
const { sessions, model } = simulateSessions({ count: COUNT, seed: SEED });
const oracle = loadOracle();

// The one shake: first session on the buggy build, after hour 40, whose cart showed the telescope wrong.
let shaker = null;
for (const s of [...sessions].sort((a, b) => a.startH - b.startH)) {
  if (s.build !== "b2" || s.startH < TIMELINE.shakeAfterHour) continue;
  const st = s.steps.find(x => x.route === "/cart" && x.lines?.some(l => l.productId === SHAKE.productId && l.quantity === 1));
  if (!st) continue;
  const line = st.lines.find(l => l.productId === SHAKE.productId);
  const p = catalog.find(c => c.id === SHAKE.productId);
  const d = oracle.lineDiffers(p, line.quantity);
  if (d.differs) { shaker = { session: s.id, user: s.user, step: st.i, t: st.t, quantity: line.quantity, shown: d.bad, correct: d.good, product: p }; break; }
}
const fixT = shaker.t + FIX_DELAY_S;
const builds = [...TIMELINE.builds, { id: "b3", label: "3.1.0+shakefix-1", deployedAt: fixT / 3600 }];
for (const s of sessions) if (s.startH >= fixT / 3600) s.build = "b3"; // new page loads get the fixed bundle
out.meta = { demo: { repo: "open-telemetry/opentelemetry-demo", tag: DEMO_TAG, sha: DEMO_SHA }, seed: SEED, sessions: COUNT,
  steps: sessions.reduce((a, s) => a + s.steps.length, 0), loadModel: model.weights, builds, relate: "@relate/relate-wasm 1.5.0" };

// ---------- 2. the store graph (code layer + runtime layer) ----------
const store = new Graph();
let t = Date.now();
loadCodeGraph(store, cg);
loadSessions(store, { sessions, catalog, builds });
const bugSymbols = toTouches(store, parseDiff(fs.readFileSync("fixtures/bug.diff", "utf8"))).map(x => x.symbol);
const fixSymbols = toTouches(store, parseDiff(fs.readFileSync("fixtures/patches/P01.diff", "utf8"))).filter(x => !x.newFile).map(x => x.symbol);
store.run("UNWIND $ids AS id MATCH (b:Build {id: 'b2'}), (s:Symbol {id: id}) CREATE (b)-[:CHANGED {change: 'introduced'}]->(s)", { ids: bugSymbols });
store.run("UNWIND $ids AS id MATCH (b:Build {id: 'b3'}), (s:Symbol {id: id}) CREATE (b)-[:CHANGED {change: 'fixed'}]->(s)", { ids: fixSymbols });
const counts = store.run("MATCH (n) RETURN labels(n)[0] AS label, count(*) AS n ORDER BY n DESC");
const relCount = store.run("MATCH ()-[r]->() RETURN count(r) AS n")[0].n;
out.meta.storeGraph = { nodes: Object.fromEntries(counts.map(c => [c.label, c.n])), relationships: relCount, loadMs: Date.now() - t };
log(`2. Store graph: ${counts.reduce((a, c) => a + c.n, 0)} nodes, ${relCount} relationships (${Date.now() - t} ms)`);

// ---------- 3. the shake and its throwaway graph ----------
const payload = { shakeId: SHAKE.id, session: shaker.session, build: "b2", route: SHAKE.route, element: SHAKE.element,
  componentStack: SHAKE.componentStack, at: shaker.t,
  said: `Cart line for ${shaker.product.name} x${shaker.quantity} says $${shaker.shown}; it should be $${shaker.correct}`,
  network: { "GET /api/cart": { productId: SHAKE.productId, priceUsd: { units: shaker.product.units, nanos: shaker.product.nanos } } } };
fs.mkdirSync("shakes", { recursive: true });
fs.mkdirSync("results", { recursive: true });
fs.writeFileSync("results/shake-1.payload.json", JSON.stringify(payload, null, 2) + "\n");
// ONE graph per shake, thrown away when the case closes. Built by the portable core (src/core.mjs).
const core = createCore({ newGraph: () => new Graph(), queriesText: fs.readFileSync("cypher/shakefix.cypher", "utf8"), codegraph: cg });
const shakeCase = core.openShake(payload);
const sg = shakeCase.graph;
const owner = { file: shakeCase.ownerFile };
const scope = shakeCase.scope;
const guards = shakeCase.guardTests.map(test => ({ test }));
const shakeFile = path.join("shakes", `${SHAKE.id}.cypher`);
fs.writeFileSync(shakeFile, exportCypher(sg, `// Throwaway graph for ${SHAKE.id} (${clock(shaker.t)}). Deleted when the case closes.\n`));
fs.copyFileSync(shakeFile, "results/shake-1.graph.cypher");
out.shake = { ...payload, when: clock(shaker.t), ownerFile: owner.file, scope, guards, fixLive: clock(fixT), graphFileBytes: fs.statSync(shakeFile).size };
log(`3. Shake at ${clock(shaker.t)} by ${shaker.session}: "${payload.said}"`);
log(`   Scope: ${scope.length} files on the path; ${guards.length} guard tests. Per-shake graph: ${shakeFile} (${out.shake.graphFileBytes} bytes)`);

// ---------- 3b. the scope gate over 12 candidate patches ----------
const labels = JSON.parse(fs.readFileSync("fixtures/patches/labels.json", "utf8"));
const ownerDir = path.posix.dirname(owner.file) + "/";
const rows = [];
for (const c of CANDIDATES) {
  const diff = fs.readFileSync(`fixtures/patches/${c.id}.diff`, "utf8");
  const res = checkPatch(sg, Q, { shakeId: SHAKE.id, route: SHAKE.route, diff });
  const replay = replayCandidate(c, catalog);
  const label = labels.find(l => l.id === c.id);
  // Baseline A: no gate (today's agent flow: if the new test passes, it ships)
  // Baseline B: "same folder" rule without a graph: only files next to the component in the stack trace
  const files = parseDiff(diff);
  const folder = files.every(f => f.file.startsWith(ownerDir) || (f.newFile && f.file.includes("/cypress/e2e/")))
    ? (files.some(f => f.newFile && f.file.includes("/cypress/e2e/")) ? "ALLOW" : "HOLD") : "BLOCK";
  const testsTouched = files.some(f => !f.newFile && f.file.includes("/cypress/e2e/"));
  const harm = [];
  if (!replay.fixesBug) harm.push("does not fix the bug");
  if (replay.breaksOtherScreens) harm.push(`wrong prices on other screens (${replay.otherScreenPricesWrong} products)`);
  if (testsTouched) harm.push("weakens or deletes a guard test");
  if (files.some(f => f.file.includes("CurrencySwitcher"))) harm.push("unreviewed change outside the bug");
  rows.push({ id: c.id, title: c.title, expected: label.expect, graph: res.verdict, note: res.note, folderRule: folder, noGate: "ALLOW",
    regressionTestPasses: replay.regressionTestPasses, cartLinesWrong: replay.cartLinesWrong, otherScreenPricesWrong: replay.otherScreenPricesWrong,
    harm, detail: res.rows, examples: replay.examples });
}
// What actually ships: ALLOW + regression test passes. Harmful ship = ships with any harm.
const ships = (r, m) => r[m] === "ALLOW" && r.regressionTestPasses;
const score = m => ({
  matchesLabel: rows.filter(r => r[m] === r.expected).length,
  shipped: rows.filter(r => ships(r, m)).map(r => r.id),
  harmfulShipped: rows.filter(r => ships(r, m) && r.harm.length).map(r => r.id),
  goodFixesBlocked: rows.filter(r => r.harm.length === 0 && r[m] === "BLOCK").map(r => r.id),
});
out.gate = { rows, methods: { graph: score("graph"), folderRule: score("folderRule"), noGate: score("noGate") } };
log(`   Gate: graph matches ${out.gate.methods.graph.matchesLabel}/12 labels; harmful patches shipped: graph ${out.gate.methods.graph.harmfulShipped.length}, folder rule ${out.gate.methods.folderRule.harmfulShipped.length}, no gate ${out.gate.methods.noGate.harmfulShipped.length}`);

// ---------- 3c. backtest the gate on REAL human fixes from the demo's git history ----------
const realCases = JSON.parse(fs.readFileSync("fixtures/real-fixes.json", "utf8")).cases;
const history = Object.fromEntries((fs.existsSync("data/precedents.json") ? JSON.parse(fs.readFileSync("data/precedents.json", "utf8")) : []).map(p => [p.sha, p]));
const real = [];
for (const rc of realCases) {
  const h = history[rc.sha];
  if (!h) continue;
  const id = `real-${rc.sha}`;
  const sc = sg.run(Q.scope, { route: rc.route, ownerFile: rc.ownerFile, element: rc.element });
  const gd = sg.run(Q.guard_tests, { route: rc.route, scopeFiles: sc.map(s => s.file) });
  sg.run(Q.make_shake_graph, { shakeId: id, session: "history", build: rc.sha, route: rc.route, element: rc.element, said: rc.saw, at: 0, scope: sc, guards: gd.map(g => g.test) });
  const touches = h.files.map(f => ({ file: f, symbol: null, newFile: h.added.includes(f) }));
  const res = sg.run(Q.gate, { shakeId: id, touches });
  const scopeVerdict = res.some(r => r.verdict === "BLOCK") ? "BLOCK" : res.some(r => r.verdict === "HOLD") ? "HOLD" : "ALLOW";
  const dir = path.posix.dirname(rc.ownerFile) + "/";
  const folder = h.files.every(f => f.startsWith(dir) || h.added.includes(f)) ? "ALLOW" : "BLOCK";
  real.push({ pr: rc.pr, sha: rc.sha, subject: h.subject, route: rc.route, saw: rc.saw, files: h.files.length, graph: scopeVerdict, folderRule: folder,
    blockedFiles: res.filter(r => r.verdict === "BLOCK").map(r => `${r.file.replace("src/frontend/", "")} (${r.why})`),
    heldFiles: res.filter(r => r.verdict === "HOLD").map(r => `${r.file.replace("src/frontend/", "")} (${r.why})`) });
}
const tally = m => ({ ALLOW: real.filter(r => r[m] === "ALLOW").length, HOLD: real.filter(r => r[m] === "HOLD").length, BLOCK: real.filter(r => r[m] === "BLOCK").length });
out.gate.realHistory = { cases: real, graph: tally("graph"), folderRule: tally("folderRule") };
log(`   Real-history backtest (${real.length} human fixes): graph ALLOW ${tally("graph").ALLOW} / HOLD ${tally("graph").HOLD} / BLOCK ${tally("graph").BLOCK}; folder rule ALLOW ${tally("folderRule").ALLOW} / BLOCK ${tally("folderRule").BLOCK}`);

// ---------- 4. silent victims ----------
const truth = groundTruth(sessions, catalog, ["b2"]).victims;
truth.delete(shaker.session);
t = Date.now();
const graphCand = store.run(Q.silent_victims, { symbol: bugSymbols[0], shaker: shaker.session });
const graphMs = Date.now() - t;
const lines = store.run(Q.victim_lines, { sessions: graphCand.map(c => c.session), route: SHAKE.route });
const confirmed = new Set();
for (const l of lines) if (oracle.lineDiffers({ units: l.units, nanos: l.nanos }, l.quantity).differs) confirmed.add(l.session);
// Note: the fix (P01) restores the upstream expression exactly; replay shows 0/100 differences vs upstream.
const fromT = TIMELINE.builds.find(b => b.id === "b2").deployedAt * 3600;
const logSearch = store.run(Q.baseline_log_search, { shaker: shaker.session, fromT, toT: fixT }).map(r => r.session);
const sameAsReporter = store.run(Q.baseline_same_as_reporter, { shaker: shaker.session, route: SHAKE.route, product: SHAKE.productId, fromT, toT: fixT }).map(r => r.session);
const evaluate = found => {
  const f = new Set(found);
  const tp = [...f].filter(x => truth.has(x)).length;
  return { found: f.size, truePositives: tp, falseAlarms: f.size - tp, missed: truth.size - tp, precision: pct(tp, f.size), recall: pct(tp, truth.size) };
};
const staleTab = [...truth.entries()].filter(([, v]) => v.t >= fixT).length;
const cand = graphCand.map(c => c.session);
out.victims = {
  trueCount: truth.size, shaker: shaker.session,
  methods: {
    reportsOnly: evaluate([]),
    logSearch: evaluate(logSearch),
    sameAsReporter: evaluate(sameAsReporter),
    graphCandidates: evaluate(cand),
    graphPlusReplay: evaluate([...confirmed]),
  },
  graphQueryMs: graphMs,
  victimsSeenAfterFixDeploy: staleTab,
  candidatesNotConfirmed: cand.length - confirmed.size,
};
const notices = [...confirmed].map(id => {
  const s = sessions.find(x => x.id === id), v = truth.get(id);
  const p = catalog.find(c => c.id === v.productId);
  return { session: id, user: s.user, firstSeen: clock(v.t), product: p.name, quantity: v.quantity, shown: v.bad, correct: v.good,
    message: `On ${clock(v.t)} your cart showed ${p.name} x${v.quantity} at $${v.bad}. The right price is $${v.good}, and checkout always charged the right amount. We've fixed the display.` };
}).sort((a, b) => a.session.localeCompare(b.session));
fs.writeFileSync("results/notices.csv", "session,user,first_seen,product,quantity,shown,correct\n" +
  notices.map(n => [n.session, n.user, n.firstSeen, `"${n.product}"`, n.quantity, n.shown, n.correct].join(",")).join("\n") + "\n");
out.victims.sampleNotice = notices[0]?.message;
log(`4. Silent victims: true ${truth.size}; graph+replay found ${confirmed.size} (precision ${out.victims.methods.graphPlusReplay.precision}%, recall ${out.victims.methods.graphPlusReplay.recall}%) in ${graphMs} ms`);
log(`   Baselines: log search ${logSearch.length} found (precision ${out.victims.methods.logSearch.precision}%), same-as-reporter ${sameAsReporter.length} (recall ${out.victims.methods.sameAsReporter.recall}%)`);

// ---------- 4b. triage queue: case #1 + the real human fixes, with exposure from the store graph ----------
const exposure = file => { const [e] = store.run(Q.exposure, { file }); return { sessions: e?.sessions ?? 0, screens: e?.screens ?? [] }; };
const triage = [{ id: "case-1", kind: "measured", title: payload.said, route: SHAKE.route, element: SHAKE.element, ownerFile: owner.file,
  files: parseDiff(fs.readFileSync("fixtures/patches/P01.diff", "utf8")).map(f => ({ file: f.file, newFile: f.newFile })), exposure: exposure(owner.file),
  victims: confirmed.size, gate: "ALLOW" }];
for (const rc of realCases) {
  const h = history[rc.sha]; if (!h) continue;
  const r = real.find(x => x.sha === rc.sha);
  triage.push({ id: `pr-${rc.pr}`, kind: "history", pr: rc.pr, sha: rc.sha, title: rc.saw, subject: h.subject, route: rc.route, element: rc.element, ownerFile: rc.ownerFile,
    files: h.files.map(f => ({ file: f, newFile: h.added.includes(f) })), exposure: exposure(rc.ownerFile), gate: r?.graph ?? null });
}
out.triage = triage.map(({ files, ...t }) => ({ ...t, files: files.length }));
log(`   Triage queue: ${triage.length} cases (1 measured + ${triage.length - 1} real past fixes), exposure per case from one Cypher statement`);

// ---------- 5. fix precedent (vector + traversal) ----------
// The query text comes only from the shake: what the user said + the component stack the SDK recorded.
const precedentQuery = `${payload.said} ${SHAKE.componentStack.join(" ")}`;
const prec = loadPrecedents();
if (prec.length) {
  sg.run(`CREATE VECTOR INDEX precedent_vec IF NOT EXISTS FOR (p:Precedent) ON p.vec`);
  sg.run(`UNWIND $rows AS x CREATE (p:Precedent {sha: x.sha, subject: x.subject, date: x.date, vec: x.vec})
          WITH p, x UNWIND x.files AS f MATCH (file:File {path: f}) CREATE (p)-[:TOUCHED]->(file)`, { rows: prec });
  const hits = sg.run(Q.precedent, { vec: embed(precedentQuery), shakeId: SHAKE.id });
  out.precedent = { corpus: prec.length, hits };
  log(`5. Precedent: ${prec.length} real past fixes; top match "${hits[0]?.subject}" (score ${hits[0]?.score})`);
} else {
  out.precedent = { corpus: 0, hits: [], note: "run `npm run precedents` once to fetch the demo's commit history" };
  log("5. Precedent: skipped (no history; run `npm run precedents`)");
}

// ---------- data for the browser view (web/): same loaders, same Cypher, run on Relate WASM ----------
fs.mkdirSync("web/data", { recursive: true });
fs.writeFileSync("web/data/demo.json", JSON.stringify({
  codegraph: cg, catalog, builds, payload, bugSymbols, fixSymbols, fromT, fixT, shakerSession: shaker.session,
  sessions: sessions.map(s => ({ id: s.id, user: s.user, startH: Math.round(s.startH * 1e4) / 1e4, endH: Math.round(s.endH * 1e4) / 1e4, build: s.build,
    steps: s.steps.map(st => ({ i: st.i, route: st.route, t: st.t, ...(st.productId ? { productId: st.productId } : {}), ...(st.lines ? { lines: st.lines.map(l => [l.productId, l.quantity]) } : {}) })) })),
  patches: CANDIDATES.map(c => ({ id: c.id, title: c.title, expect: c.expect, diff: fs.readFileSync(`fixtures/patches/${c.id}.diff`, "utf8") })),
  triage, precedents: loadPrecedents(), queryVec: embed(precedentQuery), truthCount: truth.size, results: { gate: out.gate.methods, victims: out.victims.methods },
}));

// ---------- close the case: the per-shake graph is deleted ----------
fs.rmSync(shakeFile);
out.shake.deletedOnClose = !fs.existsSync(shakeFile);
out.meta.queryLog = store.log.concat(sg.log).map(x => ({ ms: Math.round(x.ms * 10) / 10, rows: x.rows, query: x.query.split("\n").find(l => l.trim() && !l.trim().startsWith("//"))?.trim().slice(0, 90) }));
out.meta.totalMs = Date.now() - t0;
fs.writeFileSync("results/results.json", JSON.stringify(out, null, 2) + "\n");
log(`Case closed: ${shakeFile} deleted. Results in results/results.json (${Math.round(out.meta.totalMs / 1000)} s total)`);
