// Browser view: Relate WASM + the SAME loaders (src/load.mjs), gate (src/gate.mjs) and Cypher file
// (cypher/shakefix.cypher) that `npm run proof` uses in Node.
import init, { RelateDb } from "https://cdn.jsdelivr.net/npm/@relate/relate-wasm@1.5.0/relate.js";
import { loadCodeGraph, loadSessions } from "../src/load.mjs";
import { checkPatch } from "../src/gate.mjs";

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const short = f => String(f).replace("src/frontend/", "");
const chip = v => `<span class="chip ${v}">${v}</span>`;
const status = t => { $("status").textContent = t; };

class Graph {
  constructor() { this.db = new RelateDb(); this.log = []; }
  run(query, params = null) {
    const env = JSON.parse(this.db.execute(query, params ? JSON.stringify(params) : null));
    if (env.error) throw new Error(env.error);
    this.log.push({ query, ms: env.elapsed_ms });
    return env.rows;
  }
}
function parseQueries(text) {
  const out = {}; let name = null, buf = [];
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\/\/ name: (\S+)/);
    if (m) { if (name) out[name] = buf.join("\n").trim(); name = m[1]; buf = []; } else if (name) buf.push(line);
  }
  if (name) out[name] = buf.join("\n").trim();
  return out;
}
const table = (rows, cols) => `<table><tr>${cols.map(c => `<th>${esc(c[0])}</th>`).join("")}</tr>${rows.map(r => `<tr>${cols.map(c => `<td>${c[1](r)}</td>`).join("")}</tr>`).join("")}</table>`;

async function main() {
  const t0 = performance.now();
  await init();
  status("Fetching data and Cypher…");
  const [data, qText] = await Promise.all([fetch("data/demo.json").then(r => r.json()), fetch("../cypher/shakefix.cypher").then(r => r.text())]);
  const Q = parseQueries(qText);
  const p = data.payload;

  // per-shake throwaway graph (code layer + the shake)
  status("Building the per-shake graph…");
  const sg = new Graph();
  loadCodeGraph(sg, data.codegraph);
  const [owner] = sg.run(Q.owner_file, { owner: p.componentStack[0] });
  const scope = sg.run(Q.scope, { route: p.route, ownerFile: owner.file, element: p.element });
  const guards = sg.run(Q.guard_tests, { route: p.route, scopeFiles: scope.map(s => s.file) });
  sg.run(Q.make_shake_graph, { ...p, scope, guards: guards.map(g => g.test) });

  $("said").innerHTML = `<b>“${esc(p.said)}”</b><br><span class="why">Session ${esc(p.session)}, build ${esc(p.build)}, screen <code>${esc(p.route)}</code>, element <code>${esc(p.element)}</code>. The network log shows the API sent the right price, so the data layer is out of scope.</span>`;
  const order = ["pages/cart/index.tsx", "components/Cart/CartDetail.tsx", "components/CartItems/CartItems.tsx", "components/CartItems/CartItem.tsx", "components/ProductPrice/ProductPrice.tsx"];
  const byFile = Object.fromEntries(scope.map(s => [short(s.file), s]));
  $("chain").innerHTML = order.filter(f => byFile[f]).map(f => `<span class="node ${byFile[f].alsoOn.length ? "hold" : ""}" title="${byFile[f].alsoOn.length ? "also drawn on " + esc(byFile[f].alsoOn.join(", ")) : "only on this screen"}">${esc(f.startsWith("pages/") ? f.replace("pages/", "") : f.split("/").pop())}${byFile[f].alsoOn.length ? ` · shared with ${byFile[f].alsoOn.length} screens` : ""}</span>`).join('<span class="arrow">→</span>')
    + `<span class="why">&nbsp;+ ${scope.length - order.filter(f => byFile[f]).length} style files</span>`;
  $("guards").innerHTML = `Guard tests (may not be edited): ${guards.map(g => `<code>${esc(short(g.test))}</code>`).join(", ")}`;
  $("shake").hidden = false;

  // gate over the 12 patches, live
  const results = data.patches.map(pt => ({ ...pt, res: checkPatch(sg, Q, { shakeId: p.shakeId, route: p.route, diff: pt.diff }) }));
  $("gateTable").innerHTML = `<tr><th>Patch</th><th>What the agent proposed</th><th>Label (written first)</th><th>Graph verdict</th></tr>` +
    results.map((r, i) => `<tr class="click" data-i="${i}"><td>${r.id}</td><td>${esc(r.title)}</td><td>${chip(r.expect)}</td><td>${chip(r.res.verdict)}${r.res.verdict === r.expect ? "" : " ✗"}</td></tr>`).join("");
  const detail = res => table(res.rows, [["File", r => `<code>${esc(short(r.file))}</code>`], ["Function", r => esc(r.fn)], ["Verdict", r => chip(r.verdict)],
    ["Why", r => esc(r.why) + (r.via?.length ? `<div class="why">nearest link from the screen: ${r.via.map(v => esc(short(v).split("/").pop())).join(" → ")}</div>` : r.verdict === "BLOCK" && !r.why.startsWith("edits") ? `<div class="why">no link from the screen at all</div>` : "")]])
    + (res.note ? `<p class="why">Overall ${chip(res.verdict)}: ${esc(res.note)}</p>` : "");
  document.querySelectorAll("#gateTable tr.click").forEach(tr => tr.onclick = () => {
    const r = results[Number(tr.dataset.i)];
    $("gateDetail").innerHTML = `<h3>${r.id} · ${esc(r.title)} → ${chip(r.res.verdict)}</h3>${detail(r.res)}<details><summary>The diff</summary><pre>${esc(r.diff)}</pre></details>`;
  });
  $("checkMine").onclick = () => {
    try { const res = checkPatch(sg, Q, { shakeId: p.shakeId, route: p.route, diff: $("myDiff").value }); $("mineOut").innerHTML = `<p>Verdict: ${chip(res.verdict)}</p>${detail(res)}`; }
    catch (e) { $("mineOut").innerHTML = `<p class="why">${esc(e.message)}</p>`; }
  };
  $("gate").hidden = false;

  // silent victims on the store graph (runtime layer)
  status(`Loading ${data.sessions.length} sessions (${data.sessions.reduce((n, s) => n + s.steps.length, 0)} screen views) into Relate WASM… about 20–60 s; sections 1–2 are already live.`);
  await new Promise(r => setTimeout(r, 30));
  // expand the compact step format written by proof.mjs
  for (const s of data.sessions) for (const st of s.steps) { st.lines = st.lines?.map(([productId, quantity]) => ({ productId, quantity })) ?? null; st.productId ??= null; st.apis = []; }
  const store = new Graph();
  loadCodeGraph(store, data.codegraph);
  loadSessions(store, { sessions: data.sessions, catalog: data.catalog, builds: data.builds });
  store.run("UNWIND $ids AS id MATCH (b:Build {id: 'b2'}), (s:Symbol {id: id}) CREATE (b)-[:CHANGED {change: 'introduced'}]->(s)", { ids: data.bugSymbols });
  store.run("UNWIND $ids AS id MATCH (b:Build {id: 'b3'}), (s:Symbol {id: id}) CREATE (b)-[:CHANGED {change: 'fixed'}]->(s)", { ids: data.fixSymbols });
  const tq = performance.now();
  const cand = store.run(Q.silent_victims, { symbol: data.bugSymbols[0], shaker: data.shakerSession });
  const qms = Math.round(performance.now() - tq);
  const lines = store.run(Q.victim_lines, { sessions: cand.map(c => c.session), route: p.route });
  // replay with the fixed (= upstream) expression vs the buggy one, as in src/oracle.mjs
  const show = (u, n) => (u + n / 1e9).toFixed(2);
  const confirmed = new Set(lines.filter(l => { const tn = l.nanos * l.quantity; return show(l.units * l.quantity + Math.floor(tn / 1e9), tn % 1e9) !== show(l.units * l.quantity + Math.ceil(tn / 1e9), tn % 1e9); }).map(l => l.session));
  const m = data.results.victims;
  $("vStats").innerHTML = [
    ["1 shake found", `${confirmed.size}`, "silent victims (graph + replay, live in this tab)"],
    ["True count", `${data.truthCount}`, "oracle: every cart view of every session replayed"],
    ["Graph query", `${qms} ms`, `${cand.length} candidates from one Cypher statement`],
  ].map(([a, b, c]) => `<div class="stat"><div class="label">${a}</div><div class="big">${b}</div><div class="why">${c}</div></div>`).join("");
  $("vTable").innerHTML = `<tr><th>Method</th><th>Found</th><th>False alarms</th><th>Missed</th><th>Precision</th><th>Recall</th></tr>` +
    [["Reports only (today)", m.reportsOnly], ["Log search, no graph", m.logSearch], ["Same as reporter, no graph", m.sameAsReporter], ["Graph", m.graphCandidates], ["Graph + replay", m.graphPlusReplay]]
      .map(([n, x]) => `<tr><td>${n}</td><td>${x.found}</td><td>${x.falseAlarms}</td><td>${x.missed}</td><td>${x.precision}%</td><td>${x.recall}%</td></tr>`).join("");
  $("vQuery").textContent = Q.silent_victims;
  $("victims").hidden = false;

  // precedent: vector + traversal
  if (data.precedents?.length) {
    sg.run("CREATE VECTOR INDEX precedent_vec IF NOT EXISTS FOR (p:Precedent) ON p.vec");
    sg.run(`UNWIND $rows AS x CREATE (p:Precedent {sha: x.sha, subject: x.subject, date: x.date, vec: x.vec})
            WITH p, x UNWIND x.files AS f MATCH (file:File {path: f}) CREATE (p)-[:TOUCHED]->(file)`, { rows: data.precedents });
    const hits = sg.run(Q.precedent, { vec: data.queryVec, shakeId: p.shakeId });
    $("pTable").innerHTML = table(hits, [["Score", h => h.score], ["Real past fix", h => `<code>${esc(h.sha)}</code> ${esc(h.subject)}`], ["Files on this shake's path", h => h.onThisPath.map(f => `<code>${esc(short(f))}</code>`).join("<br>") || "none"]]);
    $("prec").hidden = false;
  }

  // console
  const runQ = () => { try { const t = performance.now(); const rows = sg.run($("q").value); $("qms").textContent = `${rows.length} rows · ${Math.round(performance.now() - t)} ms (per-shake graph)`;
      const cols = rows.length ? Object.keys(rows[0]) : []; $("qOut").innerHTML = table(rows.slice(0, 200), cols.map(c => [c, r => esc(JSON.stringify(r[c]))])); }
    catch (e) { $("qOut").innerHTML = `<p class="why">${esc(e.message)}</p>`; } };
  $("run").onclick = runQ; runQ();
  $("console").hidden = false;
  status(`Done in ${((performance.now() - t0) / 1000).toFixed(1)} s, all in this tab: ${sg.log.length + store.log.length} Cypher statements on Relate WASM.`);
}
main().catch(e => { status(`Error: ${e.message}`); console.error(e); });
