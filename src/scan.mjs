// Generic code-layer scanner: builds the Relate graph for ANY Next.js / React TypeScript app, no per-repo code.
//   Screen -ENTRY-> File -RENDERS-> File   (RENDERS only when the importer uses the import as a JSX tag)
//   File -USES-> File                       (every other import: hooks, data, styles, types)
//   Symbol -IN-> File ; File -EMITS-> Element (data-testid / data-cy) ; Test -CHECKS-> Element ; Test -VISITS-> Screen
// Screens come from Next.js routing (pages/ and app/). Output: the same {nodes, rels} the loaders and Cypher use.
// TypeScript compiler API only; no AI, no network.
import ts from "typescript";
import fs from "node:fs";
import path from "node:path";

export const DEFAULT_IGNORE = ["node_modules", ".next", "dist", "build", "out", "coverage", ".git", ".turbo", ".vercel", "public", "storybook-static"];
const CODE = /\.(tsx?|jsx?|mjs)$/;

function readJson(p) { try { const r = ts.parseConfigFileTextToJson(p, fs.readFileSync(p, "utf8")); return r.error ? null : r.config; } catch { return null; } } // JSONC-safe (tsconfig paths like "@/*" look like comments to a regex)

// shakefix.json (optional, at the app root or repo root): { app, ignore, protected, screens }
export function loadConfig(repoRoot, appRoot) {
  for (const p of [path.join(appRoot, "shakefix.json"), path.join(repoRoot, "shakefix.json")]) {
    const c = readJson(p); if (c) return { ...c, _file: path.relative(repoRoot, p).split(path.sep).join("/") };
  }
  return {};
}

// Find the app folder: the shallowest folder (up to 3 levels) with a Next.js pages/ or app/ directory.
export function detectApp(repoRoot) {
  const cands = [];
  const visit = (d, depth) => {
    if (depth > 3) return;
    let ents; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    const names = new Set(ents.map(e => e.name));
    const hasRoutes = ["pages", "app", "src/pages", "src/app"].some(r => fs.existsSync(path.join(d, r)) && fs.statSync(path.join(d, r)).isDirectory());
    if (hasRoutes && (names.has("package.json") || names.has("tsconfig.json"))) cands.push({ d, depth });
    for (const e of ents) if (e.isDirectory() && !DEFAULT_IGNORE.includes(e.name) && !e.name.startsWith(".")) visit(path.join(d, e.name), depth + 1);
  };
  visit(repoRoot, 0);
  cands.sort((a, b) => a.depth - b.depth);
  return cands[0]?.d ?? repoRoot;
}

function aliases(appRoot) {
  const cfg = readJson(path.join(appRoot, "tsconfig.json"))?.compilerOptions ?? {};
  const baseUrl = path.resolve(appRoot, cfg.baseUrl ?? ".");
  const out = Object.entries(cfg.paths ?? {}).map(([k, v]) => ({ prefix: k.replace(/\*$/, ""), targets: v.map(t => path.resolve(baseUrl, t.replace(/\*$/, ""))) }));
  if (cfg.baseUrl) out.push({ prefix: "", targets: [baseUrl] }); // baseUrl alone: `import x from "components/cart"`
  return out;
}

export function scanApp({ repoRoot, appRoot, ignore = [], excludeFiles = [] }) {
  repoRoot = path.resolve(repoRoot);
  const excluded = new Set(excludeFiles.map(f => path.resolve(repoRoot, f)));
  appRoot = appRoot ?? detectApp(repoRoot);
  const cfg = loadConfig(repoRoot, appRoot);
  const skip = new Set([...DEFAULT_IGNORE, ...ignore, ...(cfg.ignore ?? [])]);
  const rel = p => path.relative(repoRoot, p).split(path.sep).join("/");
  const appRel = rel(appRoot) ? rel(appRoot) + "/" : "";
  const alias = aliases(appRoot);

  const files = [];
  const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (skip.has(e.name)) continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p); else if (!excluded.has(p) && CODE.test(e.name) && !e.name.endsWith(".d.ts") && !/\.config\.[cm]?[jt]s$/.test(e.name)) files.push(p);
  } };
  walk(appRoot);
  const fileSet = new Set(files);

  const local = a => rel(a).slice(appRel.length); // path inside the app
  const provCache = new Map(); // a .tsx file that creates a React context is a provider: wiring, not drawing
  const isProvider = a => { if (!provCache.has(a)) provCache.set(a, /\.[jt]sx$/.test(a) && /createContext\s*[<(]/.test(fs.readFileSync(a, "utf8"))); return provCache.get(a); };
  const routeOf = f => {
    const l = local(f);
    let m = l.match(/^(?:src\/)?pages\/(.+)\.[jt]sx?$/);
    if (m && !m[1].startsWith("api/")) {
      const seg = m[1].replace(/(^|\/)index$/, "");
      const last = seg.split("/").pop();
      if (/^(_app|_document|_error|404|500)$/.test(last)) return null;
      return "/" + seg;
    }
    m = l.match(/^(?:src\/)?app\/(.*?)\/?page\.[jt]sx?$/);
    if (m) return "/" + m[1].split("/").filter(s => !/^\(.*\)$/.test(s) && !s.startsWith("@")).join("/");
    return null;
  };
  const kindOf = f => {
    const l = local(f);
    if (/\.(test|spec|cy)\.[cm]?[jt]sx?$/.test(l) || /(^|\/)(cypress|e2e|__tests__|tests?)\//.test(l)) return "test";
    if (/^(src\/)?pages\/api\//.test(l) || /^(src\/)?app\/.*\/route\.[jt]sx?$/.test(l)) return "api";
    if (routeOf(f)) return "screen";
    if (isProvider(f)) return "provider";
    if (/\.styled\.[jt]sx?$/.test(l) || /\.css\.[jt]s$/.test(l) || /(^|\/)styles?\/.*\.[jt]sx?$/.test(l)) return "style";
    if (/\.[jt]sx$/.test(l)) return "component";
    return "module";
  };
  const resolve = (from, spec) => {
    let bases = [];
    if (spec.startsWith(".")) bases = [path.resolve(path.dirname(from), spec)];
    else for (const a of alias) if (spec.startsWith(a.prefix)) bases.push(...a.targets.map(t => path.join(t, spec.slice(a.prefix.length))));
    for (const b of bases) for (const c of [b, `${b}.ts`, `${b}.tsx`, `${b}.js`, `${b}.jsx`, path.join(b, "index.ts"), path.join(b, "index.tsx"), path.join(b, "index.js")])
      if (fileSet.has(c)) return c;
    return null;
  };
  const barrel = f => { // index.ts that only re-exports a default
    if (!/index\.[jt]sx?$/.test(f)) return f;
    const m = fs.readFileSync(f, "utf8").match(/export \{\s*default(?:\s+as\s+\w+)?\s*\} from ['"](\.\/[^'"]+)['"]/);
    return m ? resolve(f, m[1]) ?? f : f;
  };

  const nodes = { File: [], Symbol: [], Screen: [], Element: [], Test: [], ApiRoute: [], Service: [] };
  const rels = { ENTRY: [], RENDERS: [], USES: [], IN: [], EMITS: [], CHECKS: [], VISITS: [], CALLS_API: [], HANDLED_BY: [], CALLS_RPC: [], OWNS: [], WRAPS: [] };
  const elements = new Set(), testTexts = [], apiLits = [];
  const seenEdge = new Set();
  const edge = (type, from, to) => { const k = `${type}|${from}|${to}`; if (!seenEdge.has(k)) { seenEdge.add(k); rels[type].push({ from, to }); } };

  for (const abs of files) {
    if (barrel(abs) !== abs) continue;
    const f = rel(abs), kind = kindOf(abs);
    nodes.File.push({ path: f, kind });
    const src = fs.readFileSync(abs, "utf8");
    const sf = ts.createSourceFile(abs, src, ts.ScriptTarget.Latest, true, /x$/.test(abs) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    for (const s of symbols(sf)) { const id = `${f}#${s.name}`; nodes.Symbol.push({ id, name: s.name, file: f, start: s.start, end: s.end }); edge("IN", id, f); }
    const jsxTags = new Set();
    const visit = n => {
      if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) { let t = n.tagName; while (ts.isPropertyAccessExpression(t)) t = t.expression; if (ts.isIdentifier(t)) jsxTags.add(t.text); }
      ts.forEachChild(n, visit);
    };
    visit(sf);
    const imp = new Map(); // target -> does this file draw it?
    for (const st of sf.statements) {
      if (!(ts.isImportDeclaration(st) || (ts.isExportDeclaration(st) && st.moduleSpecifier))) continue;
      let target = resolve(abs, st.moduleSpecifier.text);
      if (!target) continue;
      target = barrel(target);
      const names = [];
      const ic = ts.isImportDeclaration(st) ? st.importClause : null;
      if (ic?.name) names.push(ic.name.text);
      if (ic?.namedBindings) { if (ts.isNamespaceImport(ic.namedBindings)) names.push(ic.namedBindings.name.text); else for (const e of ic.namedBindings.elements) names.push(e.name.text); }
      // RENDERS: the importer draws the target (as a JSX tag, or a styled() wrapper of a component); anything else USES
      const tk = kindOf(target);
      const renders = (tk === "component" || tk === "screen") && (kind === "style" || names.some(n => jsxTags.has(n)));
      imp.set(target, (imp.get(target) ?? false) || renders);
    }
    for (const [t, r] of imp) edge(r ? "RENDERS" : "USES", f, rel(t));
    if (kind !== "api" && kind !== "test") {
      let txt = src; // inline `const basePath = '/api'` so `${basePath}/cart` reads as /api/cart
      for (const m of src.matchAll(/const\s+(\w+)\s*=\s*['"`](\/[\w\-/.]*)['"`]/g)) txt = txt.split("${" + m[1] + "}").join(m[2]);
      for (const m of txt.matchAll(/\/api\/[\w\-/${}.]+/g)) apiLits.push({ f, lit: m[0] });
    }
    const emitted = [...src.matchAll(/data-(?:cy|testid|test-id)=\{?\s*(?:CypressFields\.(\w+)|["'`]([^"'`]+)["'`])/g)].map(m => m[1] ?? m[2]).filter(e => !e.includes("${"));
    if (kind === "test") {
      nodes.Test.push({ file: f, name: path.basename(f) });
      const checked = [...src.matchAll(/CypressFields\.(\w+)|getByTestId\(\s*["'`]([^"'`]+)|data-(?:cy|testid)=["']?([\w-]+)/g)].map(m => m[1] ?? m[2] ?? m[3]);
      for (const c of new Set(checked)) { elements.add(c); edge("CHECKS", f, c); }
      testTexts.push({ f, src });
    } else for (const e of new Set(emitted)) { elements.add(e); edge("EMITS", f, e); }
  }
  // screens and which tests visit them (a route literal, or its last static segment inside a URL/regex)
  const shell = files.find(a => /^(src\/)?pages\/_app\.[jt]sx?$/.test(local(a)));
  const layouts = files.filter(a => /^(src\/)?app\/(.*\/)?layout\.[jt]sx?$/.test(local(a)));
  for (const abs of files) {
    const route = routeOf(abs); if (!route || barrel(abs) !== abs) continue;
    const name = route === "/" ? "Home" : route.split("/").filter(s => s && !s.startsWith("[")).pop() ?? route;
    nodes.Screen.push({ route, file: rel(abs), name });
    edge("ENTRY", route, rel(abs));
    if (shell) edge("WRAPS", rel(shell), rel(abs));
    // App Router: every layout.tsx wraps the pages below its folder
    for (const lay of layouts) if (local(abs).startsWith(path.posix.dirname(local(lay)) + "/")) edge("WRAPS", rel(lay), rel(abs));
  }
  const emitters = new Map(); for (const r of rels.EMITS) emitters.set(r.to, [...(emitters.get(r.to) ?? []), r.from]);
  for (const { f, src: raw } of testTexts) for (const s of nodes.Screen) {
    // a test visits a screen if it checks an element the screen's own file draws...
    if (rels.CHECKS.some(c => c.from === f && (emitters.get(c.to) ?? []).includes(s.file))) { edge("VISITS", f, s.route); continue; }
    // ...or names its URL (API calls like cy.request('/api/cart') are not visits)
    const src = raw.replace(/\/api\/[^'"`\s)]*/g, "");
    const stat = s.route.split("/").filter(x => x && !x.startsWith("["));
    const lit = s.route === "/" ? /(['"`])\/\1|visit\(\s*['"`]\/['"`]|goto\(\s*['"`]\/['"`]/ : null;
    const hit = lit ? lit.test(src)
      : src.includes(`'${s.route}'`) || src.includes(`"${s.route}"`) || src.includes(`\`${s.route}\``)
        || (stat.length > 0 && new RegExp(`(\\\\?/)${stat[stat.length - 1]}(\\$|\\\\?/|['"\`?])`).test(src));
    if (hit) edge("VISITS", f, s.route);
  }
  for (const e of elements) nodes.Element.push({ cy: e });
  // API routes (pages/api/** and app/**/route.ts) and the files that call them by URL
  const escRe = s => s.replace(/[.*+?^$()|\\]/g, "\\$&");
  for (const abs of files) {
    const l = local(abs);
    const m = l.match(/^(?:src\/)?pages\/(api\/.+)\.[jt]sx?$/) ?? l.match(/^(?:src\/)?app\/(api\/.*?)\/route\.[jt]sx?$/);
    if (!m) continue;
    const route = "/" + m[1].replace(/\/index$/, "");
    nodes.ApiRoute.push({ path: route });
    edge("HANDLED_BY", route, rel(abs));
    const re = new RegExp("^" + route.split("/").map(seg => /^\[.*\]$/.test(seg) ? "(?:\\$\\{[^}]+\\}|[^/]+)" : escRe(seg)).join("/") + "/?$");
    for (const { f, lit } of apiLits) if (re.test(lit)) edge("CALLS_API", f, route);
  }
  return { codegraph: { nodes, rels }, appRoot: rel(appRoot) || ".", config: cfg };
}

function symbols(sf) {
  const out = [];
  const line = pos => sf.getLineAndCharacterOfPosition(pos).line + 1;
  const add = (name, node) => out.push({ name, start: line(node.getStart(sf)), end: line(node.getEnd()) });
  for (const st of sf.statements) {
    const decl = ts.isExportAssignment(st) ? null : st;
    if (!decl) continue;
    if (ts.isFunctionDeclaration(st) && st.name) add(st.name.text, st);
    else if (ts.isClassDeclaration(st) && st.name) add(st.name.text, st);
    else if (ts.isVariableStatement(st)) {
      for (const d of st.declarationList.declarations) {
        if (!ts.isIdentifier(d.name) || !d.initializer) continue;
        const init = d.initializer;
        if (!(ts.isArrowFunction(init) || ts.isFunctionExpression(init) || ts.isCallExpression(init) || ts.isObjectLiteralExpression(init) || ts.isTaggedTemplateExpression(init) || ts.isPropertyAccessExpression(init))) continue;
        add(d.name.text, st);
        let obj = init;
        if (ts.isArrowFunction(obj) && ts.isParenthesizedExpression(obj.body)) obj = obj.body.expression;
        if (ts.isObjectLiteralExpression(obj)) for (const p of obj.properties) if (p.name && ts.isIdentifier(p.name)) add(`${d.name.text}.${p.name.text}`, p);
      }
    }
  }
  return out;
}
