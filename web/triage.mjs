// Triage queue: one throwaway Relate graph per case, opened and gated live in this tab by the same portable
// core (src/core.mjs) and Cypher file the proof uses. Case list + exposure come from `npm run proof` (web/data/demo.json).
import init, { RelateDb } from "https://cdn.jsdelivr.net/npm/@relate/relate-wasm@1.5.0/relate.js";
import { createCore } from "../src/core.mjs";

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const short = f => String(f).replace("src/frontend/", "");
const base = f => String(f).split("/").pop();
const pill = v => `<span class="pill ${v}">${v}</span>`;
const fmt = n => Number(n).toLocaleString("en-US");
const theme = new URLSearchParams(location.search).get("theme");
if (theme) document.documentElement.dataset.theme = theme;
let statements = 0;
class Graph {
  constructor() { this.db = new RelateDb(); }
  run(q, p = null) { const e = JSON.parse(this.db.execute(q, p ? JSON.stringify(p) : null)); if (e.error) throw new Error(e.error); statements++; return e.rows; }
  close() { this.db.free(); }
}
const NEXT = {
  ALLOW: c => "Ships once its regression test passes",
  HOLD: c => `Waiting for a person: ${c.res.files.filter(f => f.verdict === "HOLD").map(f => base(f.file)).join(", ")} is shared with other screens`,
  BLOCK: c => `Back to the agent: ${c.res.files.filter(f => f.verdict === "BLOCK").length} of ${c.res.files.length} files off the path`,
};
const LABEL = { ALL: "All cases", ALLOW: "Ready to ship", HOLD: "Waiting for a person", BLOCK: "Back to the agent" };

async function main() {
  const t0 = performance.now();
  await init();
  const [data, qText] = await Promise.all([fetch("data/demo.json").then(r => r.json()), fetch("../cypher/shakefix.cypher").then(r => r.text())]);
  $("engine").textContent = "Triaging…";
  const core = createCore({ newGraph: () => new Graph(), queriesText: qText, codegraph: data.codegraph });
  const tq = performance.now();
  const cases = data.triage.map(c => {
    const shake = core.openShake({ shakeId: c.id, route: c.route, element: c.element, ownerFile: c.ownerFile, said: c.title });
    const res = core.checkFiles(shake, c.files);
    const out = { ...c, res, scope: shake.scope, guards: shake.guardTests };
    core.closeShake(shake);
    return out;
  });
  const triMs = performance.now() - tq;
  let filter = "ALL", selected = cases[0].id;
  const count = v => cases.filter(c => v === "ALL" || c.res.verdict === v).length;

  const renderSum = () => {
    $("sum").innerHTML = ["ALL", "ALLOW", "HOLD", "BLOCK"].map(v => `<button class="${filter === v ? "on" : ""}" data-v="${v}">
      <span class="k">${v === "ALL" ? "" : pill(v)}${LABEL[v]}</span><span class="v">${count(v)}</span>
      <span class="s">${v === "ALL" ? `${cases.length} graphs opened and gated in ${Math.round(triMs)} ms` : v === "ALLOW" ? "on the path, one screen" : v === "HOLD" ? "shared code, a person decides" : "off the path, path shown"}</span></button>`).join("");
    document.querySelectorAll("#sum button").forEach(b => b.onclick = () => { filter = b.dataset.v; renderAll(); });
  };
  const renderQueue = () => {
    const rows = cases.filter(c => filter === "ALL" || c.res.verdict === filter);
    $("queue").innerHTML = `<tr><th>Case</th><th>What the user saw</th><th class="hide-s">Fix touches</th><th class="num hide-s">Exposure</th><th>Verdict</th></tr>` +
      rows.map(c => `<tr class="row ${c.id === selected ? "sel" : ""}" data-id="${c.id}">
        <td class="cid">${c.kind === "measured" ? "#1" : "PR " + c.pr}<div style="margin-top:4px">${c.kind === "measured" ? '<span class="tag m">measured</span>' : '<span class="tag">real fix</span>'}</div></td>
        <td><div class="ttl">${esc(c.title)}</div><div class="sub"><code>${esc(c.route)}</code> · ${esc(base(c.ownerFile))}</div><div class="next">${esc(NEXT[c.res.verdict](c))}</div></td>
        <td class="hide-s num">${c.files.length} file${c.files.length === 1 ? "" : "s"}</td>
        <td class="num hide-s">${fmt(c.exposure.sessions)}<div class="sub">sessions</div></td>
        <td>${pill(c.res.verdict)}</td></tr>`).join("");
    document.querySelectorAll("#queue tr.row").forEach(tr => tr.onclick = () => { selected = tr.dataset.id; renderAll(); });
  };
  const renderDetail = () => {
    const c = cases.find(x => x.id === selected) ?? cases[0];
    const link = c.kind === "measured" ? `<a href="case.html">Open the full case page →</a>` : `<a href="https://github.com/open-telemetry/opentelemetry-demo/pull/${c.pr}" target="_blank" rel="noopener">The real fix: PR #${c.pr} →</a>`;
    $("detail").innerHTML = `<div class="cid">${c.kind === "measured" ? "Case #1 · measured run" : `Real fix · ${esc(c.sha)}`}</div>
      <h3>${esc(c.title)}</h3>
      <div>${pill(c.res.verdict)} <span class="next">${esc(NEXT[c.res.verdict](c))}</span></div>
      ${c.kind === "measured" ? `<div style="margin-top:14px"><div class="bigv">${fmt(c.victims)} silent victims</div><div class="sub">found from this one shake, 0 missed against ground truth</div></div>` : `<div class="sub" style="margin-top:10px">${esc(c.subject)}</div>`}
      <div class="kv">
        <div class="k">Screen</div><div><code>${esc(c.route)}</code></div>
        <div class="k">Pointed at</div><div><code>${esc(short(c.ownerFile))}</code></div>
        <div class="k">Scope</div><div>${c.scope.length} files on the path · ${c.guards.length} guard test${c.guards.length === 1 ? "" : "s"}</div>
        <div class="k">Exposure</div><div>${fmt(c.exposure.sessions)} sessions opened ${c.exposure.screens.map(s => `<code>${esc(s)}</code>`).join(", ")}</div>
      </div>
      ${c.res.files.map(f => `<div class="frow"><div class="f"><code>${esc(short(f.file))}</code>${pill(f.verdict)}</div><div class="why">${esc(f.why)}</div>
        ${f.via?.length ? `<div class="via">${f.via.map(v => `<span>${esc(base(v))}</span>`).join("")}</div>` : ""}</div>`).join("")}
      <div style="margin-top:14px">${link}</div>`;
  };
  const renderAll = () => { renderSum(); renderQueue(); renderDetail(); };
  renderAll();
  $("dot").className = "dot live";
  $("engine").textContent = `Relate WASM 1.5.0 · ${cases.length} throwaway graphs · ${statements} Cypher statements · ${((performance.now() - t0) / 1000).toFixed(1)} s`;
  document.body.dataset.ready = "1";
}
main().catch(e => { $("engine").textContent = `Error: ${e.message}`; console.error(e); });
