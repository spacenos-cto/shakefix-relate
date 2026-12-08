// Builds the CODE layer of the graph from the real Astronomy Shop source:
//   Screen -ENTRY-> File -RENDERS/USES-> File ... ; Symbol -IN-> File ; File -EMITS-> Element (data-cy)
//   Test -CHECKS-> Element ; Test -VISITS-> Screen ; File -CALLS_API-> ApiRoute -HANDLED_BY-> File
//   File -CALLS_RPC-> Service -OWNS-> File (Go)
// Static analysis uses the TypeScript compiler API (no AI). Output: plain {nodes, rels} for Cypher UNWIND.
import ts from "typescript";
import fs from "node:fs";
import path from "node:path";
import { DEMO_DIR } from "./setup.mjs";

const FE = "src/frontend";
const SCREENS = [
  { route: "/", file: `${FE}/pages/index.tsx`, name: "Home" },
  { route: "/product/[productId]", file: `${FE}/pages/product/[productId]/index.tsx`, name: "Product" },
  { route: "/cart", file: `${FE}/pages/cart/index.tsx`, name: "Cart" },
  { route: "/cart/checkout/[orderId]", file: `${FE}/pages/cart/checkout/[orderId]/index.tsx`, name: "Order confirmation" },
];
const APP_SHELL = `${FE}/pages/_app.tsx`; // wraps every screen
const SKIP_DIRS = ["genproto", "protos", "public", "node_modules", ".next"];

const rel = p => path.relative(DEMO_DIR, p).split(path.sep).join("/");

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.includes(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(tsx?|jsx?)$/.test(e.name) && !e.name.endsWith(".d.ts")) out.push(p);
  }
  return out;
}

function kindOf(f) {
  if (f.includes("/cypress/e2e/")) return "test";
  if (f.includes("/pages/api/")) return "api";
  if (f.includes("/pages/")) return "screen";
  if (f.endsWith(".styled.ts") || f.includes("/styles/")) return "style";
  if (f.includes("/components/")) return "component";
  if (f.includes("/providers/")) return "provider";
  if (f.includes("/gateways/")) return "gateway";
  if (f.includes("/services/")) return "service";
  if (f.includes("/types/")) return "types";
  return "util";
}

function resolveImport(fromFile, spec) {
  if (!spec.startsWith(".")) return null; // packages are out of scope
  const base = path.resolve(path.dirname(fromFile), spec);
  for (const c of [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, path.join(base, "index.ts"), path.join(base, "index.tsx")]) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

// Collapse barrel files like components/ProductPrice/index.ts ("export { default } from './ProductPrice'").
function collapseBarrel(file) {
  if (!/index\.tsx?$/.test(file)) return file;
  const src = fs.readFileSync(file, "utf8");
  const m = src.match(/export \{\s*default\s*\} from ['"](\.\/[^'"]+)['"]/);
  if (!m) return file;
  return resolveImport(file, m[1]) ?? file;
}

function symbolsOf(sf) {
  const out = [];
  const line = pos => sf.getLineAndCharacterOfPosition(pos).line + 1;
  const add = (name, node) => out.push({ name, start: line(node.getStart(sf)), end: line(node.getEnd()) });
  for (const st of sf.statements) {
    if (ts.isFunctionDeclaration(st) && st.name) add(st.name.text, st);
    else if (ts.isClassDeclaration(st) && st.name) add(st.name.text, st);
    else if (ts.isVariableStatement(st)) {
      for (const d of st.declarationList.declarations) {
        if (!ts.isIdentifier(d.name) || !d.initializer) continue;
        const init = d.initializer;
        const fnLike = ts.isArrowFunction(init) || ts.isFunctionExpression(init) || ts.isCallExpression(init) || ts.isObjectLiteralExpression(init) || ts.isTaggedTemplateExpression(init) || ts.isPropertyAccessExpression(init);
        if (!fnLike) continue;
        add(d.name.text, st);
        // gateways: const X = () => ({ method() {...} })  -> one symbol per method too
        let obj = init;
        if (ts.isArrowFunction(obj) && ts.isParenthesizedExpression(obj.body)) obj = obj.body.expression;
        if (ts.isObjectLiteralExpression(obj)) {
          for (const p of obj.properties) if (p.name && ts.isIdentifier(p.name)) add(`${d.name.text}.${p.name.text}`, p);
        }
      }
    }
  }
  return out;
}

function goSymbols(src) {
  const lines = src.split(/\r?\n/);
  const out = [];
  lines.forEach((l, i) => {
    const m = l.match(/^func (?:\([^)]*\) )?([A-Za-z0-9_]+)/);
    if (m) out.push({ name: m[1], start: i + 1, end: lines.length });
  });
  for (let i = 0; i < out.length - 1; i++) out[i].end = out[i + 1].start - 1;
  return out;
}

export function buildCodeGraph() {
  const files = walk(path.join(DEMO_DIR, FE)).filter(f => !rel(f).startsWith(`${FE}/cypress.config`));
  const nodes = { File: [], Symbol: [], Screen: [], Element: [], Test: [], ApiRoute: [], Service: [] };
  const rels = { ENTRY: [], RENDERS: [], USES: [], IN: [], EMITS: [], CHECKS: [], VISITS: [], CALLS_API: [], HANDLED_BY: [], CALLS_RPC: [], OWNS: [], WRAPS: [] };
  const fileSet = new Set();
  const addFile = (f, kind) => { if (!fileSet.has(f)) { fileSet.add(f); nodes.File.push({ path: f, kind: kind ?? kindOf(f) }); } };
  const elements = new Set();

  for (const abs of files) {
    const f = rel(abs);
    if (/\/index\.tsx?$/.test(f) && collapseBarrel(abs) !== abs) continue; // barrels are collapsed
    const kind = kindOf(f);
    addFile(f, kind);
    const src = fs.readFileSync(abs, "utf8");
    const sf = ts.createSourceFile(abs, src, ts.ScriptTarget.Latest, true, abs.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    for (const s of symbolsOf(sf)) {
      const id = `${f}#${s.name}`;
      nodes.Symbol.push({ id, name: s.name, file: f, start: s.start, end: s.end });
      rels.IN.push({ from: id, to: f });
    }
    // imports
    for (const st of sf.statements) {
      if (!ts.isImportDeclaration(st) && !(ts.isExportDeclaration(st) && st.moduleSpecifier)) continue;
      const spec = st.moduleSpecifier.text;
      let target = resolveImport(abs, spec);
      if (!target) continue;
      target = collapseBarrel(target);
      const t = rel(target);
      const tk = kindOf(t);
      // RENDERS = a UI component used as a child; USES = data/logic/style dependency
      (tk === "component" ? rels.RENDERS : rels.USES).push({ from: f, to: t });
    }
    // data-cy elements this file emits, and elements tests check
    const cy = [...src.matchAll(/CypressFields\.([A-Za-z]+)/g)].map(m => m[1]);
    if (kind === "test") {
      nodes.Test.push({ file: f, name: path.basename(f) });
      for (const c of new Set(cy)) { elements.add(c); rels.CHECKS.push({ from: f, to: c }); }
      const visits = new Set();
      for (const m of src.matchAll(/cy\.visit\('([^']+)'/g)) visits.add(m[1]);
      if (/match', \/\\\/cart\$\//.test(src)) visits.add("/cart");
      if (/match', \/\\\/checkout\//.test(src)) visits.add("/cart/checkout/[orderId]");
      if (/ProductDetail\)\.should\('exist'\)/.test(src)) visits.add("/product/[productId]");
      for (const v of visits) rels.VISITS.push({ from: f, to: v });
    } else if (/data-cy=\{CypressFields\./.test(src)) {
      for (const m of src.matchAll(/data-cy=\{CypressFields\.([A-Za-z]+)\}/g)) { elements.add(m[1]); rels.EMITS.push({ from: f, to: m[1] }); }
    }
    // API calls (Api.gateway.ts) and RPC gateways -> services
    for (const m of src.matchAll(/url: `\$\{basePath\}(\/[a-z]+)(\/\$\{productId\})?`/g)) {
      const route = `/api${m[1]}${m[2] ? "/[productId]" : ""}`;
      rels.CALLS_API.push({ from: f, to: route });
    }
    const rpc = f.match(/gateways\/rpc\/([A-Za-z]+)\.gateway\.ts$/);
    if (rpc) rels.CALLS_RPC.push({ from: f, to: rpc[1].toLowerCase().replace("productcatalog", "product-catalog") });
  }
  // API routes -> handler files
  const routes = new Set(rels.CALLS_API.map(r => r.to));
  for (const r of routes) {
    nodes.ApiRoute.push({ path: r });
    const handler = r === "/api/products/[productId]" ? `${FE}/pages/api/products/[productId]/index.ts`
      : r === "/api/products" ? `${FE}/pages/api/products/index.ts` : `${FE}/pages${r}.ts`;
    if (fileSet.has(handler)) rels.HANDLED_BY.push({ from: r, to: handler });
  }
  // Backend services (Go checkout only gets file/symbol detail; others are service nodes)
  const services = new Set(rels.CALLS_RPC.map(r => r.to));
  for (const s of services) nodes.Service.push({ name: s });
  for (const goFile of ["src/checkout/main.go", "src/checkout/money/money.go"]) {
    const src = fs.readFileSync(path.join(DEMO_DIR, goFile), "utf8");
    addFile(goFile, "service");
    rels.OWNS.push({ from: "checkout", to: goFile });
    for (const s of goSymbols(src)) {
      const id = `${goFile}#${s.name}`;
      nodes.Symbol.push({ id, name: s.name, file: goFile, start: s.start, end: s.end });
      rels.IN.push({ from: id, to: goFile });
    }
  }
  for (const s of SCREENS) { nodes.Screen.push(s); rels.ENTRY.push({ from: s.route, to: s.file }); rels.WRAPS.push({ from: APP_SHELL, to: s.file }); }
  for (const e of elements) nodes.Element.push({ cy: e });
  return { nodes, rels };
}
