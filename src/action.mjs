// GitHub Action entry (action.yml runs this). Also runnable locally:
//   GITHUB_EVENT_PATH=event.json node src/action.mjs --repo <checkout>
// 1. Blast radius of the PR (always): which screens and tests the change reaches.
// 2. If the PR description has "ShakeFix: <route> <Component> [element]", gate it: BLOCK fails, HOLD fails until the
//    `shakefix-approved` label is added, ALLOW passes. Writes the report to the job summary and (if a token is given) a PR comment.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const BIN = fileURLToPath(new URL("../bin/shakefix.mjs", import.meta.url));
const args = process.argv.slice(2);
const repo = path.resolve(args[args.indexOf("--repo") + 1] ?? process.env.GITHUB_WORKSPACE ?? ".");
const event = process.env.GITHUB_EVENT_PATH && fs.existsSync(process.env.GITHUB_EVENT_PATH) ? JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, "utf8")) : {};
const pr = event.pull_request ?? {};
const base = process.env.INPUT_BASE || pr.base?.sha || "origin/main";
const approvedLabel = process.env.INPUT_APPROVED_LABEL || "shakefix-approved";
const approved = (pr.labels ?? []).some(l => l.name === approvedLabel);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "shakefix-"));
const bodyFile = path.join(tmp, "body.md");
fs.writeFileSync(bodyFile, (process.env.INPUT_SHAKE ? `ShakeFix: ${process.env.INPUT_SHAKE}\n` : "") + (pr.body ?? ""));

const run = (...a) => spawnSync(process.execPath, [BIN, ...a, "--repo", repo], { encoding: "utf8", env: { ...process.env, MSYS_NO_PATHCONV: "1" } });
const parts = [];
const check = run("check", "--base", base, "--markdown");
if (check.status !== 0) { console.error(check.stderr); process.exit(1); }
parts.push(check.stdout.trim());

let exit = 0;
const hasShake = /^\s*ShakeFix:\s*\/\S*\s+\S+/im.test(fs.readFileSync(bodyFile, "utf8"));
if (hasShake) {
  const gate = run("gate", "--base", base, "--pr-body", bodyFile, "--markdown");
  if (gate.status === 64) { parts.unshift(`### ShakeFix gate: could not open the shake\n${gate.stderr.trim()}`); exit = 1; }
  else {
    parts.unshift(gate.stdout.trim());
    if (gate.status === 1) exit = 1;                       // BLOCK
    if (gate.status === 2 && !approved) exit = 1;          // HOLD until a person adds the label
    if (gate.status === 2 && approved) parts.unshift(`> ✅ HOLD approved by the \`${approvedLabel}\` label.`);
  }
} else parts.push(`<sub>No \`ShakeFix: <route> <Component>\` line in the PR description, so this is a report only.</sub>`);

const report = `<!-- shakefix-report -->\n${parts.join("\n\n")}\n`;
console.log(report);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `exit=${exit}\n`);
fs.writeFileSync(path.join(process.env.RUNNER_TEMP ?? tmp, "shakefix-report.md"), report);

// one comment per PR, updated in place
const token = process.env.INPUT_GITHUB_TOKEN, repoName = process.env.GITHUB_REPOSITORY;
if (token && pr.number && repoName && process.env.INPUT_COMMENT !== "false") {
  const api = (p, o = {}) => fetch(`https://api.github.com/repos/${repoName}${p}`, { ...o, headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "content-type": "application/json" } }).then(r => r.json());
  const comments = await api(`/issues/${pr.number}/comments?per_page=100`);
  const mine = Array.isArray(comments) ? comments.find(c => c.body?.startsWith("<!-- shakefix-report -->")) : null;
  if (mine) await api(`/issues/comments/${mine.id}`, { method: "PATCH", body: JSON.stringify({ body: report }) });
  else await api(`/issues/${pr.number}/comments`, { method: "POST", body: JSON.stringify({ body: report }) });
}
process.exit(exit);
