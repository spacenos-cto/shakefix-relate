// LAYER 3 (small): fix precedent. Corpus = the Astronomy Shop's REAL past fix commits that touched the
// web frontend (subject + files), read from its public git history. Embeddings are local and free:
// hashed character trigrams (256 dims, L2-normalised). No paid API. Good enough to find "price/cart"
// fixes; it is not a semantic model (stated in MISSES.md).
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { DEMO_SHA } from "./setup.mjs";

const FILE = path.resolve("data/precedents.json");
const DIM = 256;

export function embed(text) {
  const v = new Array(DIM).fill(0);
  const s = ` ${text.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ")} `;
  for (let i = 0; i < s.length - 2; i++) {
    let h = 2166136261;
    for (let j = i; j < i + 3; j++) { h ^= s.charCodeAt(j); h = Math.imul(h, 16777619); }
    v[(h >>> 0) % DIM] += 1;
  }
  const n = Math.hypot(...v) || 1;
  return v.map(x => Math.round((x / n) * 1e5) / 1e5);
}

export function loadPrecedents() {
  if (!fs.existsSync(FILE)) return [];
  return JSON.parse(fs.readFileSync(FILE, "utf8")).map(p => ({ ...p, vec: embed(`${p.subject} ${p.files.map(f => path.basename(f)).join(" ")}`) }));
}

// npm run precedents: fetch history (treeless clone, ~1-2 min) and keep fix commits touching src/frontend.
function fetchPrecedents() {
  const dir = path.resolve(".cache/otel-demo-history");
  if (!fs.existsSync(dir)) {
    execFileSync("git", ["clone", "-q", "--bare", "--filter=blob:none", "https://github.com/open-telemetry/opentelemetry-demo", dir], { stdio: "inherit" });
  }
  const raw = execFileSync("git", ["--git-dir", dir, "log", DEMO_SHA, "--no-merges", "--format=@@%H|%ad|%s", "--date=short", "--name-status", "--", "src/frontend"],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const out = [];
  for (const block of raw.split("@@").slice(1)) {
    const [head, ...rest] = block.trim().split("\n");
    const [sha, date, subject] = head.split("|");
    if (!/\bfix(es|ed)?\b|\bbug\b/i.test(subject)) continue;
    const changes = rest.map(x => x.trim().split("\t")).filter(([, f, f2]) => /^src\/frontend\/.*\.(tsx?|jsx?)$/.test(f2 ?? f ?? ""))
      .map(([st, f, f2]) => ({ status: st[0], file: f2 ?? f }));
    if (changes.length) out.push({ sha: sha.slice(0, 10), date, subject, files: changes.map(c => c.file),
      added: changes.filter(c => c.status === "A").map(c => c.file) });
  }
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(out, null, 1) + "\n");
  console.log(`Wrote ${out.length} real frontend fix commits to data/precedents.json`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) fetchPrecedents();
