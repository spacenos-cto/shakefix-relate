// npm run parity — proves the generic any-repo scanner (src/scan.mjs) gives the same answers as the hand-tuned
// shop builder (src/codegraph.mjs): re-runs the whole proof with SHAKEFIX_SCANNER=1 and compares every verdict,
// victim and triage result. Writes results/scanner-parity.json. Exit code 1 on any difference.
import fs from "node:fs";
import { execFileSync } from "node:child_process";

execFileSync(process.execPath, ["src/proof.mjs"], { env: { ...process.env, SHAKEFIX_SCANNER: "1" }, stdio: "inherit" });
const A = JSON.parse(fs.readFileSync("results/results.json", "utf8"));
const B = JSON.parse(fs.readFileSync("results/scanner/results.json", "utf8"));
const fv = r => [r?.graph, (r?.detail ?? []).map(d => `${d.file}:${d.verdict}`)];
const v = A.victims, w = B.victims;
const checks = [
  ["owner file", A.shake.ownerFile, B.shake.ownerFile],
  ["scope files", A.shake.scope, B.shake.scope],
  ["guard tests", A.shake.guards, B.shake.guards],
  ...A.gate.rows.map((r, i) => [`gate ${r.id}`, fv(r), fv(B.gate.rows[i])]),
  ...A.gate.realHistory.cases.map((r, i) => [`real fix ${r.sha}`, [r.graph, r.blockedFiles?.length, r.heldFiles?.length], [B.gate.realHistory.cases[i]?.graph, B.gate.realHistory.cases[i]?.blockedFiles?.length, B.gate.realHistory.cases[i]?.heldFiles?.length]]),
  ["victims (true)", v.trueCount, w.trueCount],
  ...Object.keys(v.methods).map(m => [`victims ${m}`, v.methods[m], w.methods[m]]),
  ...Object.keys(A.triage).map(k => [`triage ${A.triage[k].id}`, A.triage[k].gate, B.triage[k]?.gate]),
  ["precedent top hit", A.precedent.hits[0]?.sha, B.precedent.hits[0]?.sha],
];
const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
const diffs = checks.filter(([, x, y]) => !same(x, y)).map(([name, tailored, scanner]) => ({ name, tailored, scanner }));
const report = { generatedBy: "npm run parity", compared: checks.length, identical: checks.length - diffs.length, diffs };
fs.writeFileSync("results/scanner-parity.json", JSON.stringify(report, null, 2) + "\n");
console.log(`\nScanner parity: ${report.identical}/${report.compared} answers identical to the hand-tuned shop graph.`);
for (const d of diffs) console.log("  DIFF", d.name, JSON.stringify(d.tailored), "vs", JSON.stringify(d.scanner));
process.exit(diffs.length ? 1 : 0);
