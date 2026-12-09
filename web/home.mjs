// Home dashboard: opens one throwaway Relate graph per case and gates it live in this tab, with the same portable
// core (src/core.mjs) and Cypher file the CLI, the GitHub Action, the MCP server and `npm run proof` use.
import init, { RelateDb } from "https://cdn.jsdelivr.net/npm/@relate/relate-wasm@1.5.0/relate.js";
import { createCore } from "../src/core.mjs";

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const base = f => String(f).split("/").pop();
const fmt = n => Number(n).toLocaleString("en-US");
const pill = v => `<span class="pill ${v}">${v}</span>`;
const theme = new URLSearchParams(location.search).get("theme");
if (theme) document.documentElement.dataset.theme = theme;
// product preview tabs
for (const b of document.querySelectorAll(".wtabs button")) b.onclick = () => {
  document.querySelectorAll(".wtabs button").forEach(x => x.classList.toggle("on", x === b));
  document.querySelectorAll(".win .pane").forEach(p => p.classList.toggle("on", p.id === b.dataset.pane));
};
// copy buttons on install commands
for (const box of document.querySelectorAll(".install")) {
  const pre = box.querySelector("pre"), b = document.createElement("button");
  const ico = id => `<svg class="i sm"><use href="icons.svg#${id}"/></svg>`;
  b.className = "copy"; b.type = "button"; b.innerHTML = `${ico("copy")}Copy`;
  b.onclick = async () => { try { await navigator.clipboard.writeText(pre.textContent.replace(/^\$\s*/, "")); } catch {} b.classList.add("done"); b.innerHTML = `${ico("check")}Copied`; setTimeout(() => { b.classList.remove("done"); b.innerHTML = `${ico("copy")}Copy`; }, 1600); };
  box.appendChild(b);
}
let statements = 0;
class Graph {
  constructor() { this.db = new RelateDb(); }
  run(q, p = null) { const e = JSON.parse(this.db.execute(q, p ? JSON.stringify(p) : null)); if (e.error) throw new Error(e.error); statements++; return e.rows; }
  close() { this.db.free(); }
}
const set = (id, v) => { const el = $(id); el.textContent = v; el.classList.remove("skel"); };
const bars = (id, rows, max) => { $(id).innerHTML = rows.map(r => `<div class="b"><div class="lab"><span>${r.label}</span><b>${r.text}</b></div><div class="track"><div class="fill" style="width:0;background:${r.color}" data-w="${Math.max(1.5, (100 * r.value) / max)}"></div></div></div>`).join("");
  requestAnimationFrame(() => document.querySelectorAll(`#${id} .fill`).forEach(f => f.style.width = f.dataset.w + "%")); };

async function main() {
  const t0 = performance.now();
  await init();
  const [data, qText] = await Promise.all([fetch("data/demo.json").then(r => r.json()), fetch("../cypher/shakefix.cypher").then(r => r.text())]);
  $("engine").textContent = "Opening a graph per case…";
  const core = createCore({ newGraph: () => new Graph(), queriesText: qText, codegraph: data.codegraph });
  const tq = performance.now();
  const cases = data.triage.map(c => {
    const shake = core.openShake({ shakeId: c.id, route: c.route, element: c.element, ownerFile: c.ownerFile, said: c.title });
    const res = core.checkFiles(shake, c.files);
    core.closeShake(shake);
    return { ...c, res };
  });
  const ms = Math.round(performance.now() - tq);
  $("k5").parentElement.querySelector(".k").textContent = `All ${cases.length} graphs`;
  const n = v => cases.filter(c => c.res.verdict === v).length;
  set("k0", cases.length); set("k1", n("ALLOW")); set("k2", n("HOLD")); set("k3", n("BLOCK"));
  set("k4", fmt(data.truthCount ?? data.results.victims.graphPlusReplay.truePositives));
  set("k5", `${ms} ms`);
  $("dsub").textContent = `· ${cases.length} Relate graphs opened, gated and thrown away in ${ms} ms`;
  const order = { HOLD: 0, BLOCK: 1, ALLOW: 2 };
  const top = [cases[0], ...cases.slice(1).sort((a, b) => order[a.res.verdict] - order[b.res.verdict] || b.exposure.sessions - a.exposure.sessions)].slice(0, 6);
  $("queue").innerHTML = `<tr><th>Case</th><th>What the user saw</th><th class="r">Exposure</th><th>Verdict</th></tr>` + top.map(c => `
    <tr class="row" data-href="${c.kind === "measured" ? "case.html" : "triage.html"}"><td class="cid">${c.kind === "measured" ? "#1" : "PR " + c.pr}</td>
    <td><div class="ttl">${esc(c.title)}</div><div class="sub"><code>${esc(c.route)}</code> · ${esc(base(c.ownerFile))}</div></td>
    <td class="r">${fmt(c.exposure.sessions)}<div class="sub">sessions</div></td><td>${pill(c.res.verdict)}</td></tr>`).join("");
  document.querySelectorAll("#queue tr.row").forEach(tr => tr.onclick = () => location.href = tr.dataset.href);

  const v = data.results.victims, truth = v.graphPlusReplay.truePositives;
  bars("bars", [
    { label: "Waiting for complaints", value: v.reportsOnly.found, text: `${fmt(v.reportsOnly.found)} found`, color: "var(--faint)" },
    { label: "Same screen as the reporter", value: v.sameAsReporter.found, text: `${fmt(v.sameAsReporter.missed)} missed`, color: "var(--hold)" },
    { label: "Log search", value: v.logSearch.found, text: `${fmt(v.logSearch.falseAlarms)} false alarms`, color: "var(--block)" },
    { label: "The graph", value: v.graphPlusReplay.found, text: `${fmt(truth)} found, 0 missed`, color: "var(--allow)" },
  ], v.logSearch.found);
  const g = data.results.gate;
  bars("bars2", [
    { label: "No gate: harmful fixes shipped", value: g.noGate.harmfulShipped.length, text: String(g.noGate.harmfulShipped.length), color: "var(--block)" },
    { label: "With the graph: harmful fixes shipped", value: g.graph.harmfulShipped.length, text: String(g.graph.harmfulShipped.length), color: "var(--allow)" },
    { label: "Graph verdicts matching labels written first", value: g.graph.matchesLabel, text: `${g.graph.matchesLabel}/12`, color: "var(--accent)" },
  ], 12);
  $("b3").textContent = g.graph.harmfulShipped.length;
  $("b4").textContent = fmt(truth);
  $("dot").className = "dot live";
  $("engine").textContent = `Relate WASM 1.5.0 · ${cases.length} graphs · ${statements} Cypher statements · ${((performance.now() - t0) / 1000).toFixed(1)} s`;
  document.body.dataset.ready = "1";
}
main().catch(e => { $("engine").textContent = `Error: ${e.message}`; console.error(e); });
