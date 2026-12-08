// Browser view: Relate WASM + the SAME loaders (src/load.mjs), portable core (src/core.mjs) and Cypher file
// (cypher/shakefix.cypher) that `npm run proof` uses in Node. The runtime layer loads in a Web Worker.
import init, { RelateDb } from "https://cdn.jsdelivr.net/npm/@relate/relate-wasm@1.5.0/relate.js";
import { createCore, parseQueries } from "../src/core.mjs";

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const short = f => String(f).replace("src/frontend/", "");
const base = f => String(f).split("/").pop();
const pill = v => `<span class="pill ${v}">${v}</span>`;
const fmt = n => Number(n).toLocaleString("en-US");
const usd = v => `$${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const clock = s => { const d = Math.floor(s / 86400) + 1, h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60); return `day ${d}, ${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`; };
let statements = 0;
const theme = new URLSearchParams(location.search).get("theme");
if (theme) document.documentElement.dataset.theme = theme;
const engine = (t, state = "busy") => { $("engine").textContent = t; $("dot").className = `dot ${state}`; };
const progress = p => { $("loadbar").style.width = `${Math.round(p * 100)}%`; if (p >= 1) setTimeout(() => $("loadbar").parentElement.style.opacity = 0, 400); };
const setNum = (id, html) => { const el = $(id); el.classList.remove("skel"); el.innerHTML = html; };

class Graph {
  constructor() { this.db = new RelateDb(); }
  run(query, params = null) {
    const env = JSON.parse(this.db.execute(query, params ? JSON.stringify(params) : null));
    if (env.error) throw new Error(env.error);
    statements++;
    return env.rows;
  }
  close() { this.db.free(); }
}

// ---------- 01: the scope graph, drawn ----------
function drawGraph(scope, blocked) {
  const W = 1180, H = 420, nw = 196, nh = 58;
  const byName = Object.fromEntries(scope.map(s => [base(s.file), s]));
  const chain = ["index.tsx", "CartDetail.tsx", "CartItems.tsx", "CartItem.tsx", "ProductPrice.tsx"];
  const yMid = 178;
  const nodes = [], edges = [];
  chain.forEach((n, i) => {
    const s = byName[n]; if (!s) return;
    const shared = s.alsoOn.length > 0;
    nodes.push({ id: n, x: 18 + i * 236, y: yMid, w: nw, h: nh, cls: i === 0 ? "screen" : shared ? "shared" : "path",
      label: i === 0 ? "cart/index.tsx" : n, meta: i === 0 ? "screen she saw · /cart" : shared ? `also on ${s.alsoOn.length} screens · HOLD` : n === "CartItem.tsx" ? "she pointed here · ALLOW" : "only on /cart · ALLOW" });
    if (i > 0) edges.push({ a: chain[i - 1], b: n, cls: shared ? "shared" : "path" });
  });
  const pp = byName["ProductPrice.tsx"];
  (pp?.alsoOn ?? []).forEach((r, i) => {
    const id = `screen:${r}`;
    nodes.push({ id, x: 610 + i * 190, y: 34, w: 174, h: 44, cls: "other", label: r.replace("[productId]", "[id]").replace("[orderId]", "[id]"), meta: "another screen" });
    edges.push({ a: id, b: "ProductPrice.tsx", cls: "shared", down: true });
  });
  blocked.forEach((b, i) => {
    const id = `off:${b.file}`;
    nodes.push({ id, x: 254 + i * 236, y: 330, w: nw, h: nh, cls: "off", label: base(b.file), meta: b.via.length ? `${b.via.length - 1} hop${b.via.length === 2 ? "" : "s"} away · BLOCK` : "no path · BLOCK", via: b.via });
    edges.push({ a: "index.tsx", b: id, cls: "off", off: true });
  });
  const N = Object.fromEntries(nodes.map(n => [n.id, n]));
  const curve = e => {
    const a = N[e.a], b = N[e.b];
    if (e.down) { const x1 = a.x + a.w / 2, y1 = a.y + a.h, x2 = b.x + b.w / 2 + (a.x - 800) / 8, y2 = b.y; return `M${x1},${y1} C${x1},${y1 + 40} ${x2},${y2 - 50} ${x2},${y2}`; }
    if (e.off) { const x1 = a.x + a.w / 2, y1 = a.y + a.h, x2 = b.x + b.w / 2, y2 = b.y; return `M${x1},${y1} C${x1},${y1 + 70} ${x2},${y2 - 60} ${x2},${y2}`; }
    const x1 = a.x + a.w, y1 = a.y + a.h / 2, x2 = b.x, y2 = b.y + b.h / 2; return `M${x1},${y1} C${x1 + 20},${y1} ${x2 - 20},${y2} ${x2},${y2}`;
  };
  const svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Scope graph for this shake">
    <defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="var(--allow)"/></marker></defs>
    ${edges.map((e, i) => `<path class="gedge ${e.cls} reveal" data-o="${e.off ? 30 + i : i}" d="${curve(e)}" ${e.cls === "path" ? 'marker-end="url(#arr)"' : ""}/>`).join("")}
    ${edges.filter(e => e.off).map((e, i) => { const b = N[e.b]; const x = b.x + b.w / 2, y = b.y - 30; return `<g class="reveal" data-o="${40 + i}"><circle class="xmark" cx="${x}" cy="${y}" r="10"/><text class="xmark-t" x="${x}" y="${y + 4}" text-anchor="middle">✕</text></g>`; }).join("")}
    ${nodes.map((n, i) => `<g transform="translate(${n.x},${n.y})"><g class="gnode ${n.cls} reveal" data-o="${n.cls === "off" ? 35 + i : n.cls === "other" ? 20 + i : i}"><title>${esc(n.via?.length ? "nearest link: " + n.via.map(base).join(" → ") : n.label)}</title>
      <rect width="${n.w}" height="${n.h}" rx="10"/><text x="14" y="${n.h > 50 ? 25 : 20}">${esc(n.label)}</text><text class="meta" x="14" y="${n.h > 50 ? 44 : 35}">${esc(n.meta)}</text></g></g>`).join("")}
    <text x="18" y="${yMid - 18}" style="font:600 12px var(--sans);fill:var(--allow)">THE PATH A FIX MAY TOUCH</text>
    <text x="18" y="352" style="font:600 12px var(--sans);fill:var(--faint)">WHAT THE AGENT</text>
    <text x="18" y="368" style="font:600 12px var(--sans);fill:var(--faint)">TRIED INSTEAD</text>
  </svg>`;
  $("graph").innerHTML = svg;
  const els = [...$("graph").querySelectorAll(".reveal")].sort((a, b) => a.dataset.o - b.dataset.o);
  els.forEach((el, k) => setTimeout(() => el.classList.add("in"), 120 + k * 70));
}

// ---------- 02: the gate ----------
function renderGate(results) {
  $("gateTable").innerHTML = `<tr><th></th><th>What the agent proposed</th><th>Label</th><th>Graph</th><th></th></tr>` + results.map((r, i) =>
    `<tr class="row" data-i="${i}" data-id="${r.id}"><td class="pid">${r.id}</td><td>${esc(r.title)}</td><td>${pill(r.expect)}</td><td>${pill(r.res.verdict)}</td><td class="${r.res.verdict === r.expect ? "match" : "mismatch"}">${r.res.verdict === r.expect ? "✓" : "✗"}</td></tr>`).join("");
  const select = i => {
    document.querySelectorAll("#gateTable tr.row").forEach(tr => tr.classList.toggle("sel", Number(tr.dataset.i) === i));
    $("detail").innerHTML = detailHtml(results[i].id, results[i].title, results[i].res);
  };
  document.querySelectorAll("#gateTable tr.row").forEach(tr => tr.onclick = () => select(Number(tr.dataset.i)));
  const want = new URLSearchParams(location.search).get("patch") ?? "P03";
  select(Math.max(0, results.findIndex(r => r.id === want)));
}
function detailHtml(id, title, res) {
  const why = { ALLOW: "Ships once its regression test passes.", HOLD: "Waits for a person, who sees the reason.", BLOCK: "Goes back to the agent." }[res.verdict];
  return `<div class="pid">${esc(id)}</div><h3>${esc(title)}</h3>
    <div class="verdict">${pill(res.verdict)}<span>${esc(res.note ?? why)}</span></div>
    ${res.files.map(f => `<div class="frow"><div class="f"><code>${esc(short(f.file))}</code>${pill(f.verdict)}</div>
      <div class="why">${esc(f.fn !== "(file level)" && f.fn !== "(new file)" ? f.fn + "() · " : "")}${esc(f.why)}</div>
      ${f.via?.length ? `<div class="via">${f.via.map(v => `<span>${esc(base(v))}</span>`).join("<b>→</b>")}</div>` : ""}</div>`).join("")}`;
}

// ---------- 03: victims ----------
function renderBars(m, truth, live) {
  const rows = [["Reports only (today)", m.reportsOnly], ["Log search, no graph", m.logSearch], ["Same as the reporter, no graph", m.sameAsReporter],
    ["Graph", m.graphCandidates], ["Graph + replay", { ...m.graphPlusReplay, found: live, truePositives: live, falseAlarms: 0, missed: truth - live }]];
  const max = Math.max(...rows.map(([, x]) => x.truePositives + x.falseAlarms + x.missed));
  $("bars").innerHTML = rows.map(([n, x], i) => `<div class="bar ${i === 4 ? "best" : ""}"><div class="lab"><b>${n}</b><span>${fmt(x.found)} found · ${fmt(x.falseAlarms)} false · ${fmt(x.missed)} missed</span></div>
    <div class="track"><div class="seg tp" data-w="${(100 * x.truePositives) / max}"></div><div class="seg fp" data-w="${(100 * x.falseAlarms) / max}"></div><div class="seg miss" data-w="${(100 * x.missed) / max}"></div></div></div>`).join("");
  requestAnimationFrame(() => document.querySelectorAll(".seg").forEach((s, k) => setTimeout(() => s.style.width = `${s.dataset.w}%`, 80 * Math.floor(k / 3))));
}
function renderTimeline(victims, data) {
  const W = 560, H = 210, pad = 30, bins = new Array(48).fill(0);
  for (const v of victims) bins[Math.min(47, Math.floor(v.firstSeen / 3600))]++;
  const max = Math.max(...bins, 1), bw = (W - pad * 2) / 48, x = h => pad + h * bw, y = c => H - 30 - ((H - 60) * c) / max;
  const ship = data.builds.find(b => b.id === "b2").deployedAt, shake = data.payload.at / 3600, fix = data.fixT / 3600;
  const mark = (h, label, color, dy, anchor = "start") => `<line class="tl-mark" x1="${x(h)}" x2="${x(h)}" y1="18" y2="${H - 30}" stroke="${color}"/><text class="tl-mark-t" x="${x(h) + (anchor === "end" ? -4 : 4)}" y="${18 + dy}" fill="${color}" text-anchor="${anchor}">${label}</text>`;
  $("tl").innerHTML = `<svg viewBox="0 0 ${W} ${H}">
    <rect x="${x(ship)}" y="18" width="${x(fix) - x(ship)}" height="${H - 48}" fill="var(--block-bg)" opacity=".6"/>
    ${bins.map((c, h) => c ? `<rect class="tl-bar" x="${x(h) + 1}" y="${y(c)}" width="${bw - 2}" height="${H - 30 - y(c)}" rx="1.5"/>` : "").join("")}
    <line class="tl-axis" x1="${pad}" x2="${W - pad}" y1="${H - 30}" y2="${H - 30}"/>
    ${[0, 12, 24, 36, 48].map(h => `<text class="tl-t" x="${x(h)}" y="${H - 12}" text-anchor="middle">${h === 48 ? "48 h" : (h < 24 ? "day 1 " : "day 2 ") + String(h % 24).padStart(2, "0") + ":00"}</text>`).join("")}
    ${mark(ship, "bad build ships", "var(--block)", 12)}${mark(shake, "the shake", "var(--accent)", 12, "end")}${mark(fix, "fix live", "var(--allow)", 28)}
  </svg>`;
}

async function main() {
  const t0 = performance.now();
  engine("Starting Relate WASM…"); progress(0.05);
  await init();
  const [data, qText] = await Promise.all([fetch("data/demo.json").then(r => r.json()), fetch("../cypher/shakefix.cypher").then(r => r.text())]);
  progress(0.15);
  const p = data.payload;
  const product = data.catalog.find(c => p.said.includes(c.name));
  const m = p.said.match(/says \$([\d.]+); it should be \$([\d.]+)/);
  $("who").textContent = `Shake report · session ${p.session} · ${clock(p.at)}`;
  $("quote").textContent = `“My cart says $${m?.[1]} for the ${product?.name ?? "item"}. The price is $${m?.[2]}.”`;
  $("pbad").textContent = `$${m?.[1]}`; $("pgood").textContent = `$${m?.[2]}`;
  $("facts").innerHTML = [`screen ${p.route}`, `pointed at ${p.componentStack[0]}`, `build ${p.build}`, `API sent the right price`].map(f => `<span class="fact">${esc(f)}</span>`).join("");

  // runtime layer in a worker (starts now, runs in parallel)
  const Q = parseQueries(qText);
  const worker = new Worker(new URL("./worker.mjs", import.meta.url), { type: "module" });
  const victimsDone = new Promise((resolve, reject) => {
    worker.onmessage = ({ data: msg }) => {
      if (msg.type === "progress") { progress(0.35 + 0.6 * (msg.done / msg.total)); engine(`Loading sessions into Relate · ${fmt(msg.done)} / ${fmt(msg.total)}`); }
      else if (msg.type === "done") resolve(msg); else if (msg.type === "error") reject(new Error(msg.message));
    };
    worker.onerror = e => reject(new Error(e.message));
  });
  worker.postMessage({ data, Q });

  // per-shake throwaway graph, built by the portable core
  engine("Building this shake's graph…");
  const core = createCore({ newGraph: () => new Graph(), queriesText: qText, codegraph: data.codegraph });
  core.closeShake(core.openShake({ ...p, shakeId: "warmup" })); // first call pays WASM warm-up; measure the second
  const tOpen = performance.now();
  const shake = core.openShake(p);
  const openMs = performance.now() - tOpen;
  $("guards").innerHTML = `Guard tests: ${shake.guardTests.map(t => `<code>${esc(base(t))}</code>`).join(", ")}`;
  const tGate = performance.now();
  const results = data.patches.map(pt => ({ ...pt, res: core.checkPatch(shake, pt.diff) }));
  const gateMs = (performance.now() - tGate) / data.patches.length;
  $("w1").textContent = `${Math.round(openMs)} ms`;
  $("w2").textContent = `${gateMs < 10 ? gateMs.toFixed(1) : Math.round(gateMs)} ms`;
  const blocked = ["P07", "P05", "P11", "P04"].map(id => results.find(r => r.id === id).res.files.find(f => f.verdict === "BLOCK")).filter(Boolean)
    .map(f => ({ file: f.file, via: f.via ?? [] }));
  drawGraph(shake.scope, blocked);
  renderGate(results);
  const agree = results.filter(r => r.res.verdict === r.expect).length;
  setNum("n4", `${agree}<span class="unit">/${results.length}</span>`);
  $("checkMine").onclick = () => {
    try { const res = core.checkPatch(shake, $("myDiff").value); $("mineOut").innerHTML = `<div class="detail" style="position:static;margin-top:12px">${detailHtml("Your diff", "Pasted patch", res)}</div>`; }
    catch (e) { $("mineOut").innerHTML = `<p class="s">${esc(e.message)}</p>`; }
  };
  progress(0.35);

  // precedent: vector + traversal in one statement
  const sg = shake.graph;
  if (data.precedents?.length) {
    sg.run("CREATE VECTOR INDEX precedent_vec IF NOT EXISTS FOR (p:Precedent) ON p.vec");
    sg.run(`UNWIND $rows AS x CREATE (p:Precedent {sha: x.sha, subject: x.subject, date: x.date, vec: x.vec})
            WITH p, x UNWIND x.files AS f MATCH (file:File {path: f}) CREATE (p)-[:TOUCHED]->(file)`, { rows: data.precedents });
    const hits = sg.run(Q.precedent, { vec: data.queryVec, shakeId: p.shakeId });
    $("prec").innerHTML = hits.map((h, i) => { const pr = h.subject.match(/#(\d+)/)?.[1];
      return `<div class="prow ${i === 0 ? "top" : ""}"><div class="score">${h.score.toFixed(2)}<div class="sb"><i style="width:${Math.round(h.score * 100)}%"></i></div></div>
        <div><div class="ptitle">${pr ? `<a href="https://github.com/open-telemetry/opentelemetry-demo/pull/${pr}" target="_blank" rel="noopener">${esc(h.subject)}</a>` : esc(h.subject)}</div><div class="psha">${esc(h.sha)}${i === 0 ? " · the commit that wrote the line that broke" : ""}</div></div>
        <div class="chips">${h.onThisPath.map(f => `<span class="chip">${esc(base(f))}</span>`).join("")}</div></div>`; }).join("");
  }

  // console
  const runQ = () => { try { const t = performance.now(); const rows = sg.run($("q").value); $("qms").textContent = `${rows.length} rows · ${Math.max(1, Math.round(performance.now() - t))} ms`;
      const cols = rows.length ? Object.keys(rows[0]) : [];
      $("qOut").innerHTML = `<table><tr>${cols.map(c => `<th>${esc(c)}</th>`).join("")}</tr>${rows.slice(0, 200).map(r => `<tr>${cols.map(c => `<td class="mono">${esc(typeof r[c] === "string" ? r[c] : JSON.stringify(r[c]))}</td>`).join("")}</tr>`).join("")}</table>`; }
    catch (e) { $("qOut").innerHTML = `<p class="s">${esc(e.message)}</p>`; } };
  $("run").onclick = runQ; runQ();

  // victims (worker)
  const v = await victimsDone;
  worker.terminate();
  statements += v.statements;
  const live = v.confirmed.length;
  setNum("n1", fmt(live)); $("n1s").textContent = `of ${fmt(data.truthCount)} true · from one shake`;
  setNum("n2", fmt(Math.max(0, data.truthCount - live))); $("n2s").textContent = "and 0 false alarms after replay";
  setNum("n3", `${v.ms}<span class="unit">ms</span>`); $("n3s").textContent = `over ${fmt(v.rels)} relationships`;
  $("truth").textContent = `True count ${fmt(data.truthCount)}: every cart view of every session replayed with the original and the buggy code, no graph.`;
  renderBars(data.results.victims, data.truthCount, live);
  renderTimeline(v.confirmed, data);
  const n = v.confirmed[0], prod = data.catalog.find(c => c.id === n?.product);
  if (n && prod) { $("noticeText").textContent = `On ${clock(n.firstSeen)} your cart showed ${prod.name} ×${n.quantity} at ${usd(n.bad)}. The right price is ${usd(n.good)}, and checkout always charged the right amount. We've fixed it.`; $("notice").hidden = false; }
  progress(1);
  document.body.dataset.ready = "1";
  engine(`Relate WASM 1.5.0 · ${statements} Cypher statements · ${((performance.now() - t0) / 1000).toFixed(1)} s, all in this tab`, "live");
}
main().catch(e => { engine(`Error: ${e.message}`, ""); console.error(e); });
