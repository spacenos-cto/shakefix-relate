// Ground truth, computed WITHOUT the graph: for every cart screen of every session, run the real
// line-price code from CartItem.tsx (original from git vs the injected-bug working copy) and compare
// what the user would have seen. A session is a true victim if any line it saw differs.
// The expression is extracted from the source with the TypeScript compiler API and evaluated as-is.
import ts from "typescript";
import fs from "node:fs";
import path from "node:path";
import { DEMO_DIR, BUG_FILE, originalSource } from "./setup.mjs";

function linePriceFn(src) {
  const sf = ts.createSourceFile("CartItem.tsx", src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let totalNanos = null, linePrice = null;
  const visit = n => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name)) {
      if (n.name.text === "totalNanos") totalNanos = n.initializer.getText(sf);
      if (n.name.text === "linePrice") linePrice = n.initializer.getText(sf);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  if (!totalNanos || !linePrice) throw new Error("linePrice / totalNanos not found in CartItem.tsx");
  const body = `const totalNanos = ${totalNanos}; const linePrice = ${linePrice}; return linePrice;`;
  return { fn: new Function("priceUsd", "quantity", body), code: { totalNanos, linePrice } };
}

export function loadOracle() {
  const original = linePriceFn(originalSource(BUG_FILE));
  const buggy = linePriceFn(fs.readFileSync(path.join(DEMO_DIR, BUG_FILE), "utf8"));
  const show = m => (Number(m.units) + Number(m.nanos) / 1e9).toFixed(2); // what ProductPrice prints
  const lineDiffers = (product, quantity) => {
    const priceUsd = { units: product.units, nanos: product.nanos, currencyCode: "USD" };
    const good = show(original.fn(priceUsd, quantity));
    const bad = show(buggy.fn(priceUsd, quantity));
    return { differs: good !== bad, good, bad };
  };
  return { lineDiffers, original: original.code, buggy: buggy.code };
}

// builds: which builds carry the bug (b2 only; b1 is before, b3 is the fix)
export function groundTruth(sessions, catalog, buggyBuilds) {
  const oracle = loadOracle();
  const byId = Object.fromEntries(catalog.map(p => [p.id, p]));
  const victims = new Map(); // sessionId -> first wrong line
  for (const s of sessions) {
    if (!buggyBuilds.includes(s.build)) continue;
    for (const st of s.steps) {
      if (st.route !== "/cart" || !st.lines?.length) continue;
      const hit = st.lines.map(l => ({ ...l, ...oracle.lineDiffers(byId[l.productId], l.quantity) })).find(x => x.differs);
      if (hit) { victims.set(s.id, { step: st.i, t: st.t, ...hit }); break; }
    }
  }
  return { victims, oracle };
}

// Replay a candidate patch's effect on what users SEE, by running the patched real code:
//   cartLines: CartItem.linePrice -> ProductPrice for every product x quantity 1..10 (the /cart screen)
//   otherScreens: ProductPrice for every product (Home, Product and Order screens draw it directly)
// Compared with the ORIGINAL upstream code. Files other than CartItem/ProductPrice are assumed not to
// change the number (stated in MISSES.md).
function priceTotalFn(src) {
  const sf = ts.createSourceFile("ProductPrice.tsx", src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let expr = null;
  const visit = n => { if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === "total") expr = n.initializer.getText(sf); ts.forEachChild(n, visit); };
  visit(sf);
  if (!expr) throw new Error("total not found in ProductPrice.tsx");
  return new Function("units", "nanos", `const total = ${expr}; return total.toFixed(2);`);
}

const PP_FILE = "src/frontend/components/ProductPrice/ProductPrice.tsx";
export function replayCandidate(candidate, catalog) {
  const apply = (file, src) => {
    for (const e of candidate.edits.filter(x => x.file === file)) {
      const eol = src.includes("\r\n") ? "\r\n" : "\n";
      src = src.replace(e.find.replace(/\n/g, eol), e.replace.replace(/\n/g, eol));
    }
    return src;
  };
  const cur = f => fs.readFileSync(path.join(DEMO_DIR, f), "utf8");
  return replaySources(apply(BUG_FILE, cur(BUG_FILE)), apply(PP_FILE, cur(PP_FILE)), catalog);
}

// Replay any patched pair of files (e.g. read straight from an agent's working copy) against upstream.
export function replaySources(cartItemSrc, productPriceSrc, catalog) {
  const orig = { line: linePriceFn(originalSource(BUG_FILE)).fn, total: priceTotalFn(originalSource(PP_FILE)) };
  const patched = { line: linePriceFn(cartItemSrc).fn, total: priceTotalFn(productPriceSrc) };
  const shown = (impl, p, q) => { const m = impl.line({ units: p.units, nanos: p.nanos, currencyCode: "USD" }, q); return impl.total(Number(m.units), Number(m.nanos)); };
  let cartWrong = 0, cartTotal = 0, otherWrong = 0;
  const examples = [];
  for (const p of catalog) {
    for (let q = 1; q <= 10; q++) {
      cartTotal++;
      const a = shown(orig, p, q), b = shown(patched, p, q);
      if (a !== b) { cartWrong++; if (examples.length < 2) examples.push(`/cart ${p.name} x${q}: shows ${b}, should be ${a}`); }
    }
    const a = orig.total(p.units, p.nanos), b = patched.total(p.units, p.nanos);
    if (a !== b) { otherWrong++; if (examples.length < 4) examples.push(`product page ${p.name}: shows ${b}, should be ${a}`); }
  }
  const telescope = catalog.find(p => p.id === "66VCHSJNUP");
  const regressionTestPasses = shown(patched, telescope, 1) === "349.95";
  return { regressionTestPasses, cartLinesWrong: `${cartWrong}/${cartTotal}`, otherScreenPricesWrong: `${otherWrong}/${catalog.length}`, fixesBug: cartWrong === 0, breaksOtherScreens: otherWrong > 0, examples };
}
