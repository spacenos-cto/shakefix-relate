// Regenerates fixtures/patches/*.diff (unified diffs, as an agent would emit) from fixtures/candidates.mjs.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { setup, DEMO_DIR } from "./setup.mjs";
import { CANDIDATES } from "../fixtures/candidates.mjs";

setup({ quiet: true });
const outDir = path.resolve("fixtures/patches");
fs.mkdirSync(outDir, { recursive: true });

function udiff(rel, before, after) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sfr-"));
  const a = path.join(tmp, "a"), b = path.join(tmp, "b");
  fs.writeFileSync(a, before ?? ""); fs.writeFileSync(b, after ?? "");
  const r = spawnSync("git", ["diff", "--no-index", "--no-color", a, b], { encoding: "utf8" });
  fs.rmSync(tmp, { recursive: true, force: true });
  const body = r.stdout.split(/\r?\n/).slice(4).join("\n"); // drop git's temp-path header lines
  return `diff --git a/${rel} b/${rel}\n--- ${before === null ? "/dev/null" : `a/${rel}`}\n+++ ${after === null ? "/dev/null" : `b/${rel}`}\n${body}`;
}

const labels = [];
for (const c of CANDIDATES) {
  let diff = "";
  const byFile = new Map();
  for (const e of c.edits) {
    const cur = byFile.get(e.file) ?? fs.readFileSync(path.join(DEMO_DIR, e.file), "utf8");
    const eol = cur.includes("\r\n") ? "\r\n" : "\n"; // some upstream files use CRLF
    const find = e.find.replace(/\n/g, eol), replace = e.replace.replace(/\n/g, eol);
    if (!cur.includes(find)) throw new Error(`${c.id}: text not found in ${e.file}`);
    byFile.set(e.file, cur.replace(find, replace));
  }
  for (const [file, after] of byFile) diff += udiff(file, fs.readFileSync(path.join(DEMO_DIR, file), "utf8"), after);
  for (const f of c.deleteFiles ?? []) diff += udiff(f, fs.readFileSync(path.join(DEMO_DIR, f), "utf8"), null);
  for (const f of c.newFiles) diff += udiff(f.file, null, f.content);
  fs.writeFileSync(path.join(outDir, `${c.id}.diff`), diff);
  labels.push({ id: c.id, title: c.title, expect: c.expect, why: c.why });
}
fs.writeFileSync(path.join(outDir, "labels.json"), JSON.stringify(labels, null, 2) + "\n");
console.log(`Wrote ${CANDIDATES.length} patches + labels.json to fixtures/patches/`);
