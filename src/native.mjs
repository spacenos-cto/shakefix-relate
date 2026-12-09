// npm run native  — the same per-shake graph and the same gate Cypher, on Relate's NATIVE CLI and a real .rl file.
// Uses `relate` from PATH if present; otherwise downloads the official v1.5.0 release binary from GitHub into
// .cache/bin and checks its SHA-256 against the release's SHA256SUMS before running it. Run `npm run proof` first.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { setup } from "./setup.mjs";
import { buildCodeGraph } from "./codegraph.mjs";
import { Graph } from "./db.mjs";
import { createCore } from "./core.mjs";
import { parseDiff, toTouches } from "./gate.mjs";
import { CANDIDATES } from "../fixtures/candidates.mjs";

const VERSION = "1.5.0";
const ASSETS = { "win32-x64": "relate-windows-amd64.exe", "linux-x64": "relate-linux-amd64", "linux-arm64": "relate-linux-arm64",
  "darwin-x64": "relate-darwin-amd64", "darwin-arm64": "relate-darwin-arm64" };

async function relateBinary() {
  const onPath = spawnSync("relate", ["-version"], { encoding: "utf8" });
  if (onPath.status === 0 && onPath.stdout.includes(VERSION)) return "relate";
  const asset = ASSETS[`${process.platform}-${process.arch}`];
  if (!asset) throw new Error(`No Relate ${VERSION} binary for ${process.platform}-${process.arch}; install it from https://relatedb.ai`);
  const bin = path.resolve(".cache/bin", asset);
  if (!fs.existsSync(bin)) {
    const base = `https://github.com/relatedb/relate/releases/download/v${VERSION}`;
    console.log(`Downloading ${asset} (official release v${VERSION}, ~37 MB)...`);
    const sums = await (await fetch(`${base}/SHA256SUMS`)).text();
    const want = sums.split("\n").find(l => l.trim().endsWith(asset))?.split(/\s+/)[0];
    const bytes = Buffer.from(await (await fetch(`${base}/${asset}`)).arrayBuffer());
    const got = crypto.createHash("sha256").update(bytes).digest("hex");
    if (!want || want !== got) throw new Error(`SHA-256 mismatch for ${asset}: expected ${want}, got ${got}`);
    fs.mkdirSync(path.dirname(bin), { recursive: true });
    fs.writeFileSync(bin, bytes, { mode: 0o755 });
    console.log(`SHA-256 verified: ${got}`);
  }
  return bin;
}

const R = await relateBinary();
const run = (args, input) => execFileSync(R, args, { input, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
spawnSync(R, ["telemetry", "off"], { encoding: "utf8" }); // no usage metrics from this machine
console.log(run(["-version"]).split("\n")[0]);

// 1. load the per-shake graph exported by `npm run proof` into a single-file .rl store
setup({ quiet: true });
const rl = path.resolve(".cache/shake-1.rl");
fs.rmSync(rl, { force: true });
const t = Date.now();
run(["query", "-d", rl], fs.readFileSync("results/shake-1.graph.cypher", "utf8"));
const count = q => JSON.parse(run(["-d", rl, "--read-only", "--format", "json", "-c", q]).trim().split("\n")[0]);
const first = o => Object.values(o.data?.[0] ?? o.rows?.[0] ?? o[0] ?? o)[0];
const nodes = first(count("MATCH (n) RETURN count(n) AS n")), rels = first(count("MATCH ()-[r]->() RETURN count(r) AS n"));
console.log(`.rl store: ${path.relative(".", rl)} (${fs.statSync(rl).size} bytes, ${nodes} nodes, ${rels} relationships, ${Date.now() - t} ms)`);

// 2. the gate statement on the .rl store (native) vs on the WASM per-shake graph, for all 12 patches
const core = createCore({ newGraph: () => new Graph(), queriesText: fs.readFileSync("cypher/shakefix.cypher", "utf8"), codegraph: buildCodeGraph() });
const shake = core.openShake(JSON.parse(fs.readFileSync("results/shake-1.payload.json", "utf8")));
const dir = path.resolve(".cache/native");
fs.mkdirSync(dir, { recursive: true });
let same = 0, total = 0;
const rows = [];
for (const c of CANDIDATES) {
  const diff = fs.readFileSync(`fixtures/patches/${c.id}.diff`, "utf8");
  const wasm = core.checkPatch(shake, diff).files.map(f => f.verdict);
  const tf = path.join(dir, `${c.id}.json`);
  fs.writeFileSync(tf, JSON.stringify(toTouches(shake.graph, parseDiff(diff))));
  const out = run(["-d", rl, "--read-only", "--format", "json", "--param", "shakeId=shake-1", "--fetch-params", `touches=${tf}`, "-c", core.Q.gate]);
  const parsed = out.trim().split("\n").map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  const native = parsed.flatMap(r => r.data ?? r.rows ?? (r.verdict ? [r] : [])).map(r => r.verdict);
  total += wasm.length;
  same += wasm.filter((v, i) => v === native[i]).length;
  rows.push({ id: c.id, native, wasm, match: JSON.stringify(native) === JSON.stringify(wasm) });
}
for (const r of rows) console.log(`  ${r.id}  native ${r.native.join(",").padEnd(18)} wasm ${r.wasm.join(",").padEnd(18)} ${r.match ? "same" : "DIFFERENT"}`);
console.log(`Native CLI vs WASM: ${same}/${total} file verdicts identical across ${rows.length} patches.`);
fs.writeFileSync("results/native.json", JSON.stringify({ relate: run(["-version"]).split("\n")[0], rlBytes: fs.statSync(rl).size, nodes, rels, same, total, rows }, null, 2) + "\n");
fs.copyFileSync(rl, "results/shake-1.rl"); // archived copy for judges: open with `relate -d results/shake-1.rl`
fs.rmSync(rl); // the case is closed: the working .rl file goes too
console.log(`Case closed: ${path.relative(".", rl)} deleted. Archived store: results/shake-1.rl. Results in results/native.json`);
process.exit(same === total ? 0 : 1);
