// "Run on your repo" page: copy buttons, plus the proof loaded live from the repo's result files.
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const pill = v => `<span class="pill ${v}">${v}</span>`;
const icon = id => `<svg class="i sm"><use href="icons.svg#${id}"/></svg>`;
const theme = new URLSearchParams(location.search).get("theme");
if (theme) document.documentElement.dataset.theme = theme;

for (const box of document.querySelectorAll(".code")) {
  const pre = box.querySelector("pre");
  if (getComputedStyle(pre).backgroundColor === "rgb(13, 19, 33)") box.classList.add("dark");
  const b = document.createElement("button");
  b.className = "copy"; b.type = "button"; b.innerHTML = `${icon("copy")}Copy`;
  b.onclick = async () => {
    const text = pre.textContent.replace(/^\$ /, "");
    try { await navigator.clipboard.writeText(text); } catch { const r = document.createRange(); r.selectNodeContents(pre); getSelection().removeAllRanges(); getSelection().addRange(r); }
    b.classList.add("done"); b.innerHTML = `${icon("check")}Copied`;
    setTimeout(() => { b.classList.remove("done"); b.innerHTML = `${icon("copy")}Copy`; }, 1600);
  };
  box.appendChild(b);
}

const [parity, app] = await Promise.all([
  fetch("../results/scanner-parity.json").then(r => r.json()).catch(() => null),
  fetch("../results/second-app.json").then(r => r.json()).catch(() => null),
]);
if (parity) $("parity").textContent = `${parity.identical}/${parity.compared}`;
if (app) {
  $("cm-method").textContent = `${app.cases.length} real fixes from its git history. ${app.method}`;
  $("cm-tally").innerHTML = Object.entries(app.tally).filter(([, n]) => n).map(([v, n]) => `${pill(v)} <b style="margin-right:8px">${n}</b>`).join("");
  const why = c => {
    if (c.verdict === "BLOCK") return "Miss: the fix changed a child of the component we named";
    if (c.note) return "In scope, one screen; held only because the repo has no tests";
    const held = c.files.find(f => f.verdict === "HOLD");
    return held ? `Shared: ${held.why.replace("on the path, but also drawn on", "also on")}` : "";
  };
  $("cm").innerHTML = `<tr><th>Real fix</th><th>Gate</th><th>Why</th><th style="text-align:right">Time</th></tr>` + app.cases.map(c => `<tr>
    <td><a href="https://github.com/vercel/commerce/commit/${c.sha}" target="_blank" rel="noopener"><code>${c.sha}</code></a> ${esc(c.subject.replace(/\s*\(#\d+\)$/, ""))}<div class="muted"><code>${esc(c.screen)}</code> · ${esc(c.component)}</div></td>
    <td>${pill(c.verdict)}</td><td class="muted">${esc(why(c))}</td><td style="text-align:right;white-space:nowrap" class="muted">${(c.ms / 1000).toFixed(1)} s</td></tr>`).join("");
}
document.body.dataset.ready = "1";
