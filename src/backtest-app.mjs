// npm run backtest:commerce — the product on a second real app it was never tuned on (vercel/commerce).
// For each real human fix: check out its parent, build the Relate graph with the generic scanner, gate the real diff.
// Writes results/second-app.json. Clones the repo into .cache/apps/commerce if missing.
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";

const spec = JSON.parse(fs.readFileSync("fixtures/second-app/commerce-fixes.json", "utf8"));
const dir = path.resolve(".cache/apps/commerce");
const git = (...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8", maxBuffer: 64 << 20 });
if (!fs.existsSync(dir)) execFileSync("git", ["clone", "-q", "--depth", "200", spec.repo, dir], { stdio: "inherit" });
const back = git("rev-parse", "HEAD").trim();
const tmp = path.resolve(".cache/apps/fix.diff");
const rows = [];
try {
  for (const c of spec.cases) {
    git("checkout", "-q", "-f", `${c.sha}^`);
    fs.writeFileSync(tmp, git("show", "--format=", c.sha));
    const t = Date.now();
    const r = spawnSync(process.execPath, ["bin/shakefix.mjs", "gate", "--repo", dir, "--diff", tmp, "--screen", c.screen, "--component", c.component, "--json"], { encoding: "utf8", env: { ...process.env, MSYS_NO_PATHCONV: "1" } });
    const ms = Date.now() - t;
    if (r.status === 64) { rows.push({ ...c, verdict: "NOT OPENED", reason: r.stderr.trim(), ms }); continue; }
    const j = JSON.parse(r.stdout);
    rows.push({ ...c, verdict: j.verdict, note: j.note, ms, files: j.files.map(f => ({ file: f.file, fn: f.fn, verdict: f.verdict, why: f.why })) });
  }
} finally { git("checkout", "-q", "-f", back); }
const tally = Object.fromEntries(["ALLOW", "HOLD", "BLOCK", "NOT OPENED"].map(v => [v, rows.filter(r => r.verdict === v).length]));
fs.writeFileSync("results/second-app.json", JSON.stringify({ generatedBy: "npm run backtest:commerce", repo: spec.repo, method: spec.method, tally, cases: rows }, null, 2) + "\n");
console.log(`vercel/commerce, ${rows.length} real fixes:`, tally);
for (const r of rows) console.log(`  ${r.verdict.padEnd(10)} ${r.sha} ${r.subject.slice(0, 60).padEnd(60)} ${r.ms} ms${r.note ? "  (" + r.note + ")" : ""}${r.reason ? "  " + r.reason : ""}`);
