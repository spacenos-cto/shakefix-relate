// Builds the RUNTIME layer: user sessions on the Astronomy Shop.
//
// HONEST NOTE: these sessions are SIMULATED. They follow the demo's own load generator
// (src/load-generator/locustfile.py at the pinned commit): same tasks, same task weights, same
// product list, same quantities, same 1-10 s waits. Two deviations, both stated in MISSES.md:
//   1. A browser user's cart persists within the session (the locust HttpUser uses a new user id per
//      add-to-cart, so its cart views are mostly empty; a real browser session keeps its cart).
//   2. Screens follow the real frontend code: add-to-cart pushes the user to /cart, checkout lands on
//      /cart/checkout/[orderId], every screen's header fetches GET /api/cart (CartProvider in _app.tsx).
// Prices come from the demo's real catalog (src/postgresql/init.sql).
import fs from "node:fs";
import path from "node:path";
import { DEMO_DIR } from "./setup.mjs";

export const TIMELINE = {
  hours: 48,
  builds: [
    { id: "b1", label: "3.1.0", deployedAt: 0 },
    { id: "b2", label: "3.1.0+cart-polish", deployedAt: 14 }, // ships the rounding slip
    // b3 (the fix) is deployed by ShakeFix after the shake; its time is computed in proof.mjs
  ],
  shakeAfterHour: 40, // first visibly-wrong cart after this hour is the one shake
};

export function loadCatalog() {
  const sql = fs.readFileSync(path.join(DEMO_DIR, "src/postgresql/init.sql"), "utf8");
  const out = [];
  for (const m of sql.matchAll(/\('([A-Z0-9]{10})',\s*'((?:[^']|'')*)',[\s\S]*?'USD',\s*(\d+),\s*(\d+),/g)) {
    out.push({ id: m[1], name: m[2].replace(/''/g, "'"), units: Number(m[3]), nanos: Number(m[4]) });
  }
  if (out.length !== 10) throw new Error(`Expected 10 products in init.sql, parsed ${out.length}`);
  return out;
}

function locustModel() {
  const src = fs.readFileSync(path.join(DEMO_DIR, "src/load-generator/locustfile.py"), "utf8");
  const products = [...src.match(/products = \[([\s\S]*?)\]/)[1].matchAll(/"([A-Z0-9]{10})"/g)].map(m => m[1]);
  const quantities = src.match(/quantity = random\.choice\(\[([0-9, ]+)\]\)/)[1].split(",").map(Number);
  const weights = {};
  for (const m of src.matchAll(/@task\((\d+)\)\s+def (\w+)/g)) weights[m[2]] = Number(m[1]);
  const multi = src.match(/item_count = random\.choice\(\[([0-9, ]+)\]\)/)[1].split(",").map(Number);
  return { products, quantities, weights, multi };
}

// Small deterministic PRNG so every run makes identical sessions (seed in results).
export function rng(seed) {
  let a = seed >>> 0;
  const next = () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { next, pick: arr => arr[Math.floor(next() * arr.length)], int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)) };
}

export function simulateSessions({ count = 4000, seed = 20261211 } = {}) {
  const model = locustModel();
  // Frontend-facing tasks only. flood_home is a no-op while its flag is off (default);
  // ask_agent talks to the separate agent service, not the web frontend.
  const tasks = ["index", "browse_product", "get_recommendations", "get_ads", "view_cart", "add_to_cart", "checkout", "checkout_multi"];
  const total = tasks.reduce((s, t) => s + model.weights[t], 0);
  const R = rng(seed);
  const drawTask = () => { let x = R.next() * total; for (const t of tasks) { x -= model.weights[t]; if (x < 0) return t; } return tasks.at(-1); };
  const buildAt = h => [...TIMELINE.builds].reverse().find(b => h >= b.deployedAt).id;

  const sessions = [];
  for (let i = 0; i < count; i++) {
    const startH = R.next() * TIMELINE.hours;
    const s = { id: `s${String(i).padStart(5, "0")}`, user: `u${String(i).padStart(5, "0")}`, startH, build: buildAt(startH), steps: [] };
    let t = startH * 3600; // seconds
    const cart = new Map();
    const step = (route, extra = {}) => {
      s.steps.push({ i: s.steps.length, route, t: Math.round(t), apis: ["GET /api/cart", ...(extra.apis ?? [])], productId: extra.productId ?? null,
        lines: extra.lines ?? null });
      t += R.int(1, 10);
    };
    const cartLines = () => [...cart.entries()].map(([productId, quantity]) => ({ productId, quantity }));
    const addToCart = () => {
      const p = R.pick(model.products), q = R.pick(model.quantities);
      step("/product/[productId]", { productId: p, apis: [`GET /api/products/${p}`, "GET /api/recommendations", "GET /api/data"] });
      cart.set(p, (cart.get(p) ?? 0) + q);
      step("/cart", { lines: cartLines(), apis: ["POST /api/cart", "GET /api/shipping"] });
    };
    const checkout = () => {
      const lines = cartLines();
      step("/cart/checkout/[orderId]", { lines, apis: ["POST /api/checkout"] });
      cart.clear();
    };
    step("/", { apis: ["GET /api/products", "GET /api/data"] }); // on_start -> index
    const n = R.int(2, 14);
    for (let k = 0; k < n; k++) {
      const task = drawTask();
      if (task === "index") step("/", { apis: ["GET /api/products", "GET /api/data"] });
      else if (task === "browse_product") { const p = R.pick(model.products); step("/product/[productId]", { productId: p, apis: [`GET /api/products/${p}`, "GET /api/recommendations", "GET /api/data"] }); }
      else if (task === "get_recommendations" || task === "get_ads") t += R.int(1, 10); // API-only, no new screen
      else if (task === "view_cart") step("/cart", { lines: cartLines(), apis: ["GET /api/shipping"] });
      else if (task === "add_to_cart") addToCart();
      else if (task === "checkout") { addToCart(); checkout(); }
      else if (task === "checkout_multi") { const m = R.pick(model.multi); for (let j = 0; j < m; j++) addToCart(); checkout(); }
    }
    s.endH = t / 3600;
    sessions.push(s);
  }
  return { sessions, model };
}
