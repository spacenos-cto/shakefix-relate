#!/usr/bin/env node
// shakefix — a scope gate for AI-written fixes, on any Next.js / React TypeScript repo. Powered by Relate (embedded graph DB).
// Every command builds a fresh in-memory Relate graph of your app (screens -> components -> files -> functions -> tests),
// asks it one Cypher question, and throws it away. No server, no account, no AI model, nothing leaves your machine.
//
//   shakefix scan   [--repo DIR]                                   what the graph sees: screens, shared components, tests
//   shakefix check  [--base REF | --diff FILE | --files a,b]       blast radius of a change: which screens + tests it reaches
//   shakefix scope  --screen ROUTE --component NAME|PATH           what a fix for a bug on that screen may touch
//   shakefix gate   --screen ROUTE --component NAME|PATH (--base REF | --diff FILE)
//                                                                  ALLOW / HOLD / BLOCK for a fix, per file, with the reason
//   shakefix mcp    [--repo DIR]                                   the same tools for coding agents, over MCP (stdio)
// Common flags: --json, --markdown, --pr-body FILE (reads "ShakeFix: <route> <component>" from a PR description).
// Exit codes (gate): 0 ALLOW, 1 BLOCK, 2 HOLD. Config: optional shakefix.json ({ "protected": [globs], "ignore": [dirs] }).
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { scanApp } from "../src/scan.mjs";
import { Graph } from "../src/db.mjs";
import { createCore, parseQueries } from "../src/core.mjs";
import { loadCodeGraph } from "../src/load.mjs";

const QTEXT = fs.readFileSync(new URL("../cypher/shakefix.cypher", import.meta.url), "utf8");
const argv = process.argv.slice(2);
const cmd = argv[0] && !argv[0].startsWith("--") ? argv.shift() : "help";
const flag = n => argv.includes(`--${n}`);
const opt = n => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : undefined; };
const repo = path.resolve(opt("repo") ?? ".");
const fmt = flag("json") ? "json" : flag("markdown") ? "md" : "text";
const die = (msg, code = 64) => { console.error(msg); process.exit(code); };

function usage() {
  console.log(fs.readFileSync(new URL(import.meta.url), "utf8").split("\n").filter(l => l.startsWith("//")).map(l => l.slice(3)).join("\n"));
}

// ---------- shared ----------
function scan(excludeFiles = []) {
  const t = Date.now();
  const r = scanApp({ repoRoot: repo, excludeFiles });
  return { ...r, scanMs: Date.now() - t };
}
const globRe = g => new RegExp("^" + g.split("/").map(s => s === "**" ? "\u0000" : s.replace(/[.+^$()|[\]\\{}]/g, "\\$&").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]")).join("/").replace(/\u0000\//g, "(?:.*/)?").replace(/\/\u0000/g, "(?:/.*)?").replace(/\u0000/g, ".*") + "$");
const protectedBy = (cfg, file) => (cfg.protected ?? []).find(g => globRe(g).test(file));

function gitDiff() {
  if (opt("diff")) return fs.readFileSync(path.resolve(opt("diff")), "utf8");
  const base = opt("base");
  if (!base) return null;
  const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", maxBuffer: 64 << 20 });
  let from = base;
  try { from = git("merge-base", base, "HEAD").trim(); } catch { /* base may already be a commit on this branch */ }
  let diff = git("diff", from, "--");
  // new files an agent has not committed yet still count (that is where its regression test usually is)
  for (const f of git("ls-files", "--others", "--exclude-standard").split("\n").filter(Boolean))
    diff += `\ndiff --git a/${f} b/${f}\nnew file mode 100644\n--- /dev/null\n+++ b/${f}\n@@ -0,0 +1 @@\n+\n`;
  return diff;
}
function changedFiles() {
  if (opt("files")) return opt("files").split(",").map(s => ({ file: s.trim(), newFile: false }));
  const d = gitDiff();
  if (d == null) die("Say what changed: --base <git ref> (e.g. origin/main), --diff <file.diff> or --files a,b");
  const out = [];
  let cur = null;
  for (const l of d.split(/\r?\n/)) {
    if (l.startsWith("--- ")) cur = l.slice(4).replace(/^a\//, "").trim();
    else if (l.startsWith("+++ ")) { const n = l.slice(4).replace(/^b\//, "").trim(); out.push({ file: n === "/dev/null" ? cur : n, newFile: cur === "/dev/null" }); }
  }
  return out;
}
function shakeSpec(files) {
  let screen = opt("screen"), comp = opt("component") ?? opt("file"), element = opt("element");
  if ((!screen || !comp) && opt("pr-body")) {
    const m = fs.readFileSync(path.resolve(opt("pr-body")), "utf8").match(/^\s*ShakeFix:\s*(\/\S*)\s+(\S+)(?:\s+(\S+))?/im);
    if (m) [screen, comp, element] = [m[1], m[2], m[3]];
  }
  if (!screen || !comp) return null;
  const spec = { shakeId: "cli", route: screen, element, said: opt("said") ?? "" };
  if (/[/.]/.test(comp)) {
    const hit = files.find(f => f.path === comp) ?? files.find(f => f.path.endsWith("/" + comp.replace(/^\.?\//, "")));
    if (!hit) die(`No file matching "${comp}" in the scanned app.`);
    spec.ownerFile = hit.path;
  } else spec.componentStack = [comp];
  return spec;
}
const pill = v => ({ ALLOW: "🟢 ALLOW", HOLD: "🟡 HOLD", BLOCK: "🔴 BLOCK" })[v] ?? v;
const out = s => process.stdout.write(s + "\n");

// ---------- commands ----------
function cmdScan() {
  const { codegraph: cg, appRoot, config, scanMs } = scan();
  const g = new Graph(); loadCodeGraph(g, cg);
  const Q = parseQueries(QTEXT);
  const comps = cg.nodes.File.filter(f => f.kind === "component").map(f => f.path);
  const reach = comps.length ? g.run(Q.blast_radius, { files: comps }) : [];
  const shared = reach.filter(r => r.screens.length > 1).sort((a, b) => b.screens.length - a.screens.length);
  const res = { app: appRoot, config: config._file ?? null, scanMs,
    counts: Object.fromEntries(Object.entries(cg.nodes).map(([k, v]) => [k, v.length])),
    relationships: Object.values(cg.rels).reduce((s, r) => s + r.length, 0),
    screens: cg.nodes.Screen.map(s => ({ route: s.route, file: s.file, tests: cg.rels.VISITS.filter(v => v.to === s.route).map(v => v.from) })),
    sharedComponents: shared.map(r => ({ file: r.file, screens: r.screens })),
    untestedScreens: cg.nodes.Screen.filter(s => !cg.rels.VISITS.some(v => v.to === s.route)).map(s => s.route) };
  g.close();
  if (fmt === "json") return out(JSON.stringify(res, null, 2));
  out(`\nShakeFix scanned ${res.app} in ${scanMs} ms → Relate graph: ${Object.entries(res.counts).filter(([, n]) => n).map(([k, n]) => `${n} ${k}`).join(", ")}, ${res.relationships} relationships`);
  out(`\nScreens (${res.screens.length}):`);
  for (const s of res.screens) out(`  ${s.route.padEnd(34)} ${s.tests.length ? `${s.tests.length} test${s.tests.length > 1 ? "s" : ""}` : "no e2e test"}`);
  out(`\nShared components (a fix here reaches more than one screen → HOLD for a person): ${shared.length}`);
  for (const r of shared.slice(0, 12)) out(`  ${r.file.slice(res.app === "." ? 0 : res.app.length + 1).padEnd(52)} ${r.screens.length} screens`);
  if (shared.length > 12) out(`  … ${shared.length - 12} more (--json for all)`);
  if (res.untestedScreens.length) out(`\nScreens no test visits: ${res.untestedScreens.join(", ")}`);
  out(`\nNext: shakefix check --base origin/main    (what does my branch reach?)\n      shakefix scope --screen ${res.screens[0]?.route ?? "/"} --component <Name>\n`);
}

function cmdCheck() {
  const { codegraph: cg, config } = scan();
  const files = changedFiles();
  const g = new Graph(); loadCodeGraph(g, cg);
  const rows = g.run(parseQueries(QTEXT).blast_radius, { files: files.map(f => f.file) });
  g.close();
  for (const r of rows) r.protected = protectedBy(config, r.file) ?? null;
  const screens = [...new Set(rows.flatMap(r => r.screens))], tests = [...new Set(rows.flatMap(r => r.tests))];
  const res = { changed: rows.length, screens, tests, protectedHits: rows.filter(r => r.protected).map(r => r.file), files: rows };
  if (fmt === "json") return out(JSON.stringify(res, null, 2));
  if (fmt === "md") {
    out(`### ShakeFix blast radius\nThis change reaches **${screens.length} screen${screens.length === 1 ? "" : "s"}**${screens.length ? `: ${screens.map(s => `\`${s}\``).join(", ")}` : ""}. Tests that cover them: ${tests.length ? tests.map(t => `\`${path.basename(t)}\``).join(", ") : "none"}.`);
    if (res.protectedHits.length) out(`\n> 🟡 Touches protected paths (shakefix.json): ${res.protectedHits.map(f => `\`${f}\``).join(", ")}. A person should approve.`);
    out(`\n| File | Screens it reaches | Tests |\n|---|---|---|`);
    for (const r of rows) out(`| \`${r.file}\`${r.protected ? " 🔒" : ""} | ${r.screens.length ? r.screens.map(s => `\`${s}\``).join(" ") : (r.kind === "test" ? "test file" : r.kind ? "none" : "not app code")} | ${r.tests.length} |`);
    out(`\n<sub>Computed by one Cypher query on a throwaway [Relate](https://github.com/relatedb/relate) graph of this repo. Add \`ShakeFix: <route> <Component>\` to the PR description to gate it against a bug report.</sub>`);
    return;
  }
  out(`\nThis change reaches ${screens.length} screen(s): ${screens.join(", ") || "none"}`);
  for (const r of rows) out(`  ${r.file}${r.protected ? `  [protected: ${r.protected}]` : ""}\n      → ${r.screens.join(", ") || (r.kind ? "no screen" : "not app code")}`);
  out(`Tests covering those screens: ${tests.join(", ") || "none"}\n`);
}

// The graph is the app BEFORE the change: files the change adds (e.g. its new regression test) are left out,
// so a new test can never count as an existing guard test.
function openShake(newFiles = []) {
  const { codegraph: cg, config } = scan(newFiles);
  const files = cg.nodes.File;
  const spec = shakeSpec(files);
  if (!spec) die('Say which bug this fix is for: --screen <route> --component <Name or path>   (or a PR body line "ShakeFix: /cart CartItem")');
  const core = createCore({ newGraph: () => new Graph(), queriesText: QTEXT, codegraph: cg });
  let shake;
  try { shake = core.openShake(spec); } catch (e) { die(e.message, 64); }
  if (!shake.scope.length) die(`"${shake.ownerFile}" is not drawn on ${spec.route} (no render path). Check the route and component.`, 64);
  return { core, shake, config, spec };
}

function cmdScope() {
  const { core, shake, config, spec } = openShake();
  const res = { screen: spec.route, component: shake.ownerFile, scope: shake.scope.map(s => ({ ...s, protected: protectedBy(config, s.file) ?? null })), guardTests: shake.guardTests,
    rules: ["Change only files in scope. A file also drawn on other screens (alsoOn) is HOLD: a person approves.",
      "Add a NEW regression test. Never edit an existing guard test.", "Anything else is BLOCK."] };
  core.closeShake(shake);
  if (fmt === "json") return out(JSON.stringify(res, null, 2));
  out(`\nA fix for a bug on ${res.screen} in ${res.component} may touch:`);
  for (const s of res.scope) out(`  ${s.alsoOn.length || s.protected ? "HOLD " : "ALLOW"}  ${s.file}${s.alsoOn.length ? `  (also drawn on ${s.alsoOn.join(", ")})` : ""}${s.protected ? `  (protected: ${s.protected})` : ""}`);
  out(`Guard tests (must stay green, may not be edited): ${res.guardTests.join(", ") || "none"}\nEverything else: BLOCK.\n`);
}

function cmdGate() {
  const diff = gitDiff();
  if (diff == null) die("Gate what? --base <git ref> or --diff <file.diff>");
  const added = [...diff.matchAll(/^--- \/dev\/null\r?\n\+\+\+ b\/(.+?)\r?$/gm)].map(m => m[1].trim());
  const { core, shake, config, spec } = openShake(added);
  const r = core.checkPatch(shake, diff);
  for (const f of r.files) { const p = protectedBy(config, f.file); if (p && f.verdict === "ALLOW") { f.verdict = "HOLD"; f.why = `on the path, but ${p} is protected in shakefix.json`; } }
  const verdict = r.files.some(f => f.verdict === "BLOCK") ? "BLOCK" : r.files.some(f => f.verdict === "HOLD") ? "HOLD" : r.verdict;
  const res = { verdict, note: verdict === r.verdict ? r.note : null, screen: spec.route, component: shake.ownerFile, files: r.files };
  core.closeShake(shake);
  if (fmt === "json") out(JSON.stringify(res, null, 2));
  else if (fmt === "md") {
    out(`### ShakeFix gate: ${pill(verdict)}\nFix for a bug on \`${res.screen}\` in \`${res.component}\`.${res.note ? ` ${res.note}.` : ""}\n\n| | File | Function | Why |\n|---|---|---|---|`);
    for (const f of res.files) out(`| ${pill(f.verdict)} | \`${f.file}\` | \`${f.fn}\` | ${f.why}${f.via?.length ? ` (nearest link: ${f.via.map(v => `\`${String(v).split("/").pop()}\``).join(" → ")})` : ""} |`);
    out(`\n<sub>${verdict === "HOLD" ? "HOLD: a person approves (add the `shakefix-approved` label). " : verdict === "BLOCK" ? "BLOCK: send it back to the agent with this table. " : ""}Decided by one Cypher statement on a throwaway [Relate](https://github.com/relatedb/relate) graph built for this PR.</sub>`);
  } else {
    out(`\nVERDICT: ${verdict}${res.note ? ` (${res.note})` : ""}   fix for ${res.screen} → ${res.component}`);
    for (const f of res.files) out(`  ${f.verdict.padEnd(5)}  ${f.file}  [${f.fn}]\n         ${f.why}${f.via?.length ? `\n         nearest link: ${f.via.map(v => String(v).split("/").pop()).join(" -> ")}` : ""}`);
    out("");
  }
  process.exit(verdict === "BLOCK" ? 1 : verdict === "HOLD" ? 2 : 0);
}

async function cmdMcp() {
  process.env.SHAKEFIX_REPO = repo;
  await import("../src/mcp-server.mjs");
}

const COMMANDS = { scan: cmdScan, check: cmdCheck, scope: cmdScope, gate: cmdGate, mcp: cmdMcp, help: usage };
if (!COMMANDS[cmd]) die(`Unknown command "${cmd}". Run: shakefix help`);
await COMMANDS[cmd]();
