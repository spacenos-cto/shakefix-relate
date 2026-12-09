// npm run baseline — plain text search vs the Relate graph, on the 11 triage cases (case #1 + 10 real past fixes).
// Question for each case: "which screens does this change reach?"
//
//   GREP (no graph): what a developer or agent does by hand. One hop, plain text, `git grep` in the app folder:
//     1. files whose import path ends in the changed file's name (`from '../CartItems'`, `'./CartItems.styled'`)
//     2. files that mention any name the changed file exports (`git grep -w CartItems`)
//     A hit (or the changed file itself) that is a page file is a screen. Generous: a hit on pages/_app or
//     pages/_document counts as every screen, because a developer knows those wrap every page.
//   GRAPH: the ShakeFix product query. The generic scanner builds the Relate graph, then the `blast_radius`
//     statement in cypher/shakefix.cypher (the one `shakefix check` and the GitHub Action run).
//   TRUTH (independent of both): for every page, the set of files Next.js bundles into it: the closure of its
//     runtime imports (type-only imports skipped), resolved by the TypeScript compiler's own module resolver,
//     plus pages/_app and pages/_document, which wrap every page. A screen is affected if its bundle contains a
//     file the real fix changed. Also checked: did the method reach the screen where the user SAW the bug
//     (hand-labelled before the gate ran: fixtures/real-fixes.json)?
// Code is checked at the shop's pinned tag (3.1.0), as in the existing backtest. Writes results/baseline.json.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import ts from "typescript";
import { setup, DEMO_DIR } from "./setup.mjs";
import { scanApp } from "./scan.mjs";
import { Graph, loadQueries } from "./db.mjs";
import { loadCodeGraph } from "./load.mjs";

setup({ quiet: true });
const APP = "src/frontend";
const appAbs = path.join(DEMO_DIR, APP);
const demo = JSON.parse(fs.readFileSync("web/data/demo.json", "utf8"));
const labels = Object.fromEntries(JSON.parse(fs.readFileSync("fixtures/real-fixes.json", "utf8")).cases.map(c => [`pr-${c.pr}`, c.route]));
labels["case-1"] = "/cart";
const exists = f => fs.existsSync(path.join(DEMO_DIR, f));
const isCode = f => /\.(tsx?|jsx?)$/.test(f) && !f.endsWith(".d.ts");

// ---------- screens (Next.js pages router convention; same universe the scanner uses) ----------
const allFiles = execFileSync("git", ["-C", DEMO_DIR, "ls-files", APP], { encoding: "utf8" }).split("\n").filter(f => f && isCode(f) && !f.includes("/node_modules/"));
const routeOf = f => {
  const m = f.slice(APP.length + 1).match(/^pages\/(.+)\.[jt]sx?$/);
  if (!m || m[1].startsWith("api/")) return null;
  const seg = m[1].replace(/(^|\/)index$/, "");
  return /^(_app|_document|_error|404|500)$/.test(seg.split("/").pop()) ? null : "/" + seg;
};
const pages = allFiles.filter(routeOf);
const ALL_SCREENS = pages.map(routeOf).sort();
const WRAPPERS = [`${APP}/pages/_app.tsx`, `${APP}/pages/_document.tsx`].filter(exists);

// ---------- TRUTH: per-page bundle closure with the TypeScript module resolver (no scanner, no graph) ----------
const cfgPath = path.join(appAbs, "tsconfig.json");
const cfg = ts.parseJsonConfigFileContent(ts.readConfigFile(cfgPath, ts.sys.readFile).config, ts.sys, appAbs);
const host = ts.createCompilerHost(cfg.options);
const relOf = abs => path.relative(DEMO_DIR, abs).split(path.sep).join("/");
const depCache = new Map();
function runtimeDeps(file) {
  if (depCache.has(file)) return depCache.get(file);
  const abs = path.join(DEMO_DIR, file);
  const sf = ts.createSourceFile(abs, fs.readFileSync(abs, "utf8"), ts.ScriptTarget.Latest, true, /x$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const specs = [];
  const visit = n => {
    if (ts.isImportDeclaration(n) && !n.importClause?.isTypeOnly) specs.push(n.moduleSpecifier.text);
    else if (ts.isExportDeclaration(n) && n.moduleSpecifier && !n.isTypeOnly) specs.push(n.moduleSpecifier.text);
    else if (ts.isCallExpression(n) && (n.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(n.expression) && n.expression.text === "require")) && n.arguments[0] && ts.isStringLiteral(n.arguments[0])) specs.push(n.arguments[0].text);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  const out = [];
  for (const s of specs) {
    const r = ts.resolveModuleName(s, abs, cfg.options, host).resolvedModule;
    if (!r || r.isExternalLibraryImport) continue;
    const f = relOf(r.resolvedFileName);
    if (f.startsWith(APP + "/") && !f.endsWith(".d.ts")) out.push(f);
  }
  depCache.set(file, out);
  return out;
}
function closure(roots) {
  const seen = new Set(roots), stack = [...roots];
  while (stack.length) for (const d of runtimeDeps(stack.pop())) if (!seen.has(d)) { seen.add(d); stack.push(d); }
  return seen;
}
const wrapperBundle = closure(WRAPPERS);
const bundles = Object.fromEntries(pages.map(p => [routeOf(p), new Set([...closure([p]), ...wrapperBundle])]));
const truthScreens = files => ALL_SCREENS.filter(s => files.some(f => bundles[s].has(f)));

// ---------- GREP: one hop, plain text ----------
const gitGrep = args => {
  try { return execFileSync("git", ["-C", DEMO_DIR, "grep", "-l", ...args, "--", `${APP}/*.ts`, `${APP}/*.tsx`], { encoding: "utf8" }).split("\n").filter(Boolean); }
  catch (e) { if (e.status === 1) return []; throw e; }
};
function exportedNames(file) {
  const abs = path.join(DEMO_DIR, file);
  const sf = ts.createSourceFile(abs, fs.readFileSync(abs, "utf8"), ts.ScriptTarget.Latest, true, /x$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const names = new Set();
  const exported = n => ts.getCombinedModifierFlags?.(n) & ts.ModifierFlags.Export || n.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword);
  for (const st of sf.statements) {
    if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st) || ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st) || ts.isEnumDeclaration(st)) && st.name && exported(st)) names.add(st.name.text);
    else if (ts.isVariableStatement(st) && exported(st)) for (const d of st.declarationList.declarations) { if (ts.isIdentifier(d.name)) names.add(d.name.text); }
    else if (ts.isExportAssignment(st) && ts.isIdentifier(st.expression)) names.add(st.expression.text);
    else if (ts.isExportDeclaration(st) && st.exportClause && ts.isNamedExports(st.exportClause)) for (const e of st.exportClause.elements) if (e.name.text !== "default") names.add(e.name.text);
  }
  return [...names];
}
function grepReach(changed) {
  const hits = new Set(changed);
  const terms = [];
  for (const f of changed) {
    let stem = path.posix.basename(f).replace(/\.[jt]sx?$/, "");
    if (stem === "index") stem = path.posix.basename(path.posix.dirname(f));
    terms.push({ file: f, importPath: stem, names: exportedNames(f) });
    for (const h of gitGrep(["-E", `['"][^'"]*/${stem.replace(/[.[\]]/g, "\\$&")}['"]`])) hits.add(h);
    const names = exportedNames(f);
    if (names.length) for (const h of gitGrep(["-w", ...names.flatMap(n => ["-e", n])])) if (h !== f) hits.add(h);
  }
  const wrapperHit = [...hits].some(h => WRAPPERS.includes(h));
  const screens = wrapperHit ? [...ALL_SCREENS] : [...new Set([...hits].map(routeOf).filter(Boolean))].sort();
  return { screens, hitFiles: [...hits].sort(), wrapperHit, terms };
}
// variant: keep grepping (imports + exported names) from every new hit until nothing new turns up. Counts the searches.
function grepRepeated(changed) {
  const hits = new Set(changed), queue = [...changed];
  let searches = 0;
  while (queue.length) {
    const f = queue.shift();
    let stem = path.posix.basename(f).replace(/\.[jt]sx?$/, "");
    if (stem === "index") stem = path.posix.basename(path.posix.dirname(f));
    const found = gitGrep(["-E", `['"][^'"]*/${stem.replace(/[.[\]]/g, "\\$&")}['"]`]); searches++;
    const names = exportedNames(f);
    if (names.length) { found.push(...gitGrep(["-w", ...names.flatMap(n => ["-e", n])])); searches++; }
    for (const h of found) if (!hits.has(h) && isCode(h)) { hits.add(h); queue.push(h); }
  }
  const screens = [...hits].some(h => WRAPPERS.includes(h)) ? [...ALL_SCREENS] : [...new Set([...hits].map(routeOf).filter(Boolean))].sort();
  return { screens, searches, filesRead: hits.size };
}
function grepImportsOnly(changed) { // variant: import paths only, no exported-name search (fewer false alarms)
  const hits = new Set(changed);
  for (const f of changed) {
    let stem = path.posix.basename(f).replace(/\.[jt]sx?$/, "");
    if (stem === "index") stem = path.posix.basename(path.posix.dirname(f));
    for (const h of gitGrep(["-E", `['"][^'"]*/${stem.replace(/[.[\]]/g, "\\$&")}['"]`])) hits.add(h);
  }
  return [...hits].some(h => WRAPPERS.includes(h)) ? [...ALL_SCREENS] : [...new Set([...hits].map(routeOf).filter(Boolean))].sort();
}

// ---------- GRAPH: the product's own query ----------
const Q = loadQueries("cypher/shakefix.cypher");
const tScan = Date.now();
const { codegraph } = scanApp({ repoRoot: DEMO_DIR });
const scanMs = Date.now() - tScan;
const g = new Graph();
loadCodeGraph(g, codegraph);
const graphReach = changed => {
  const t = Date.now();
  const rows = g.run(Q.blast_radius, { files: changed });
  return { screens: [...new Set(rows.flatMap(r => r.screens))].sort(), ms: Date.now() - t };
};

// ---------- run ----------
const score = (found, truth) => ({
  found: found.length,
  hits: found.filter(s => truth.includes(s)).length,
  missed: truth.filter(s => !found.includes(s)),
  falseAlarms: found.filter(s => !truth.includes(s)),
});
const cases = [];
for (const c of demo.triage) {
  const changed = c.files.filter(f => !f.newFile).map(f => f.file);
  const inTree = changed.filter(exists), code = inTree.filter(isCode);
  const truth = truthScreens(code);
  const grep = grepReach(code), graph = graphReach(code), grepImp = grepImportsOnly(code), grepRep = grepRepeated(code);
  const bug = labels[c.id];
  cases.push({
    id: c.id, title: c.title, pr: c.pr ?? null, sha: c.sha ?? null, bugScreen: bug,
    changedFiles: changed.map(f => f.replace(APP + "/", "")), notInTodaysTree: changed.filter(f => !exists(f)).map(f => f.replace(APP + "/", "")),
    truth,
    grep: { ...score(grep.screens, truth), screens: grep.screens, reachedBugScreen: grep.screens.includes(bug), wrapperHit: grep.wrapperHit, hitFiles: grep.hitFiles.map(f => f.replace(APP + "/", "")), searched: grep.terms.map(t => ({ file: t.file.replace(APP + "/", ""), importPath: t.importPath, names: t.names })) },
    grepImportsOnly: { ...score(grepImp, truth), screens: grepImp, reachedBugScreen: grepImp.includes(bug) },
    grepRepeated: { ...score(grepRep.screens, truth), screens: grepRep.screens, reachedBugScreen: grepRep.screens.includes(bug), searches: grepRep.searches, filesHit: grepRep.filesRead },
    graph: { ...score(graph.screens, truth), screens: graph.screens, reachedBugScreen: graph.screens.includes(bug), queryMs: graph.ms },
  });
}
g.close();
const sum = m => ({
  truthScreens: cases.reduce((a, c) => a + c.truth.length, 0),
  found: cases.reduce((a, c) => a + c[m].found, 0),
  correct: cases.reduce((a, c) => a + c[m].hits, 0),
  missed: cases.reduce((a, c) => a + c[m].missed.length, 0),
  falseAlarms: cases.reduce((a, c) => a + c[m].falseAlarms.length, 0),
  casesWithAMiss: cases.filter(c => c[m].missed.length).length,
  casesExact: cases.filter(c => !c[m].missed.length && !c[m].falseAlarms.length).length,
  bugScreenReached: cases.filter(c => c[m].reachedBugScreen).length,
});
const totals = { grep: sum("grep"), grepImportsOnly: sum("grepImportsOnly"), grepRepeated: { ...sum("grepRepeated"), searches: cases.reduce((a, c) => a + c.grepRepeated.searches, 0) }, graph: sum("graph") };
const res = {
  generatedBy: "npm run baseline",
  app: { repo: "open-telemetry/opentelemetry-demo", tag: "3.1.0", folder: APP, screens: ALL_SCREENS },
  definitions: {
    grep: "One hop of plain text search with git grep in src/frontend (*.ts, *.tsx): files whose import path ends in the changed file's name, plus files that mention any name the changed file exports (-w). Page files among the hits (and the changed files themselves) are the screens; a hit on pages/_app or pages/_document counts as every screen.",
    grepImportsOnly: "Same, import-path search only (no exported-name search).",
    grepRepeated: "Not one hop: keep running both searches on every new hit until nothing new turns up (what a patient developer or agent would do). Reported with the number of git grep searches it took.",
    graph: "ShakeFix's blast_radius Cypher statement on the Relate graph built by the generic scanner (src/scan.mjs), as run by `shakefix check` and the GitHub Action.",
    truth: "For each page, the files Next.js bundles into it: the closure of its runtime imports (type-only imports skipped), resolved by the TypeScript compiler's module resolver from tsconfig, plus pages/_app and pages/_document (they wrap every page). A screen is affected when its bundle contains a file the real fix changed. Built without the scanner or the graph.",
    bugScreen: "The screen where a user saw the bug, labelled by hand from the commit subject before the gate ran (fixtures/real-fixes.json).",
    scope: "Files the fix changed that exist at tag 3.1.0 (new test files and files not in today's tree are left out, as in the existing backtest).",
  },
  scanMs, totals, cases,
};
fs.writeFileSync("results/baseline.json", JSON.stringify(res, null, 2) + "\n");

const pad = (s, n) => String(s).padEnd(n);
console.log(`\nWhich screens does each fix reach? ${cases.length} cases, ${ALL_SCREENS.length} screens (${ALL_SCREENS.join(", ")})`);
console.log(`${pad("case", 9)} ${pad("truth", 6)} ${pad("grep found/miss/false", 22)} ${pad("graph found/miss/false", 23)} bug screen reached (grep, graph)`);
for (const c of cases) console.log(`${pad(c.id, 9)} ${pad(c.truth.length, 6)} ${pad(`${c.grep.found} / ${c.grep.missed.length} / ${c.grep.falseAlarms.length}`, 22)} ${pad(`${c.graph.found} / ${c.graph.missed.length} / ${c.graph.falseAlarms.length}`, 23)} ${c.grep.reachedBugScreen ? "yes" : "NO "}, ${c.graph.reachedBugScreen ? "yes" : "NO"}`);
for (const [m, t] of Object.entries(totals)) console.log(`${pad(m, 16)} truth ${t.truthScreens} affected screens: found ${t.correct}, missed ${t.missed}, false alarms ${t.falseAlarms}; exact on ${t.casesExact}/${cases.length} cases; reached the bug screen in ${t.bugScreenReached}/${cases.length}`);
console.log("Wrote results/baseline.json");
