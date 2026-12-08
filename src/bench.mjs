// npm run bench — what an embedded, throwaway Relate graph costs per bug report, measured.
// Lifecycle of one shake: open a fresh in-process graph -> load the code layer -> compute scope -> gate a
// patch -> export to one file -> close and delete. No server, no network, one process.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { setup } from "./setup.mjs";
import { buildCodeGraph } from "./codegraph.mjs";
import { Graph } from "./db.mjs";
import { createCore } from "./core.mjs";
import { exportCypher } from "./export.mjs";

const require = createRequire(import.meta.url);
const RUNS = 25;
setup({ quiet: true });
const cg = buildCodeGraph();
const queriesText = fs.readFileSync("cypher/shakefix.cypher", "utf8");
const payload = JSON.parse(fs.readFileSync("results/shake-1.payload.json", "utf8"));
const diffs = ["P01", "P03", "P07"].map(id => fs.readFileSync(`fixtures/patches/${id}.diff`, "utf8"));
const core = createCore({ newGraph: () => new Graph(), queriesText, codegraph: cg });

const median = a => { const s = [...a].sort((x, y) => x - y); return Math.round(s[Math.floor(s.length / 2)] * 10) / 10; };
const p95 = a => { const s = [...a].sort((x, y) => x - y); return Math.round(s[Math.ceil(s.length * 0.95) - 1] * 10) / 10; };
const t = { open: [], gate: [], export: [], close: [], total: [] };
let bytes = 0, nodes = 0, rels = 0;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sfr-bench-"));
core.closeShake(core.openShake(payload)); // warm the WASM module once
for (let i = 0; i < RUNS; i++) {
  const t0 = performance.now();
  const shake = core.openShake({ ...payload, shakeId: `bench-${i}` });
  const t1 = performance.now();
  for (const d of diffs) core.checkPatch(shake, d);
  const t2 = performance.now();
  const file = path.join(tmp, `shake-${i}.cypher`);
  fs.writeFileSync(file, exportCypher(shake.graph));
  const t3 = performance.now();
  bytes = fs.statSync(file).size;
  if (i === 0) { nodes = shake.graph.run("MATCH (n) RETURN count(n) AS n")[0].n; rels = shake.graph.run("MATCH ()-[r]->() RETURN count(r) AS n")[0].n; }
  core.closeShake(shake);
  fs.rmSync(file);
  const t4 = performance.now();
  t.open.push(t1 - t0); t.gate.push((t2 - t1) / diffs.length); t.export.push(t3 - t2); t.close.push(t4 - t3); t.total.push(t4 - t0);
}
fs.rmSync(tmp, { recursive: true, force: true });

const results = JSON.parse(fs.readFileSync("results/results.json", "utf8"));
const native = fs.existsSync("results/native.json") ? JSON.parse(fs.readFileSync("results/native.json", "utf8")) : null;
const wasmBytes = fs.statSync(require.resolve("@relate/relate-wasm/relate_bg.wasm")).size;
const out = {
  runs: RUNS, machine: `${os.cpus()[0].model.trim()}, ${os.cpus().length} threads, Node ${process.version}`,
  perShake: {
    openAndScopeMs: { median: median(t.open), p95: p95(t.open) },
    gatePerPatchMs: { median: median(t.gate), p95: p95(t.gate) },
    exportToFileMs: { median: median(t.export), p95: p95(t.export) },
    closeAndDeleteMs: { median: median(t.close), p95: p95(t.close) },
    wholeLifecycleMs: { median: median(t.total), p95: p95(t.total) },
    graph: { nodes, relationships: rels, fileBytes: bytes, rlFileBytes: native?.rlBytes ?? null },
  },
  victims: { queryMs: results.victims.graphQueryMs, storeRelationships: results.meta.storeGraph.relationships, storeLoadMs: results.meta.storeGraph.loadMs },
  engine: { package: "@relate/relate-wasm 1.5.0", wasmBytes, servers: 0, processes: 1, network: "none" },
  nativeParity: native ? `${native.same}/${native.total} file verdicts identical (CLI ${native.relate}, .rl store)` : "run npm run native",
};
fs.writeFileSync("results/bench.json", JSON.stringify(out, null, 2) + "\n");
const p = out.perShake;
console.log(`One shake, start to finish (median of ${RUNS}): ${p.wholeLifecycleMs.median} ms`);
console.log(`  open fresh graph + load code layer + scope: ${p.openAndScopeMs.median} ms (p95 ${p.openAndScopeMs.p95})`);
console.log(`  gate one patch: ${p.gatePerPatchMs.median} ms   export to one file: ${p.exportToFileMs.median} ms   close + delete: ${p.closeAndDeleteMs.median} ms`);
console.log(`  graph: ${nodes} nodes, ${rels} relationships, ${bytes} bytes as Cypher${native ? `, ${native.rlBytes} bytes as .rl` : ""}`);
console.log(`Engine: WASM ${Math.round(wasmBytes / 1024 / 1024 * 10) / 10} MB, 0 servers, 1 process. ${out.nativeParity}`);
