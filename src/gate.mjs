// Scope gate: turn an agent's unified diff into "touches" (file + function), then let Cypher decide.
// No AI in here: parsing is mechanical, the verdict is the `gate` query in cypher/shakefix.cypher.

// Any test file, in any repo: *.test.ts, *.spec.tsx, *.cy.ts, or anything under cypress/, e2e/, __tests__/, test(s)/
export const isTestFile = f => /\.(test|spec|cy)\.[cm]?[jt]sx?$/.test(f) || /(^|\/)(cypress|e2e|__tests__|tests?)\//.test(f);

// Parse a unified diff -> [{ file, newFile, deletedFile, lines: [old-file line numbers touched] }]
export function parseDiff(diff) {
  const files = [];
  let cur = null, oldLine = 0;
  for (const raw of diff.split(/\r?\n/)) {
    if (raw.startsWith("diff --git")) { cur = null; continue; }
    if (raw.startsWith("--- ")) { cur = { oldPath: raw.slice(4).replace(/^a\//, "").trim(), lines: new Set() }; continue; }
    if (raw.startsWith("+++ ") && cur) {
      const np = raw.slice(4).replace(/^b\//, "").trim();
      cur.file = np === "/dev/null" ? cur.oldPath : np;
      cur.newFile = cur.oldPath === "/dev/null";
      cur.deletedFile = np === "/dev/null";
      files.push(cur);
      continue;
    }
    const h = raw.match(/^@@ -(\d+)(?:,\d+)? \+\d+(?:,\d+)? @@/);
    if (h && cur) { oldLine = Number(h[1]); continue; }
    if (!cur || cur.newFile) continue;
    if (raw.startsWith("-")) { cur.lines.add(oldLine); oldLine++; }
    else if (raw.startsWith("+")) { cur.lines.add(Math.max(oldLine - 1, 1)); } // insertion anchors to the line before
    else if (raw.startsWith(" ")) oldLine++;
  }
  return files.map(f => ({ file: f.file, newFile: f.newFile, deletedFile: f.deletedFile, lines: [...f.lines].sort((a, b) => a - b) }));
}

// Map touched lines to the innermost Symbol (function/component) that contains them.
export function toTouches(g, parsed) {
  const touches = [];
  for (const f of parsed) {
    if (f.newFile) { touches.push({ file: f.file, symbol: null, newFile: true, isTest: isTestFile(f.file) }); continue; }
    const syms = g.run("MATCH (s:Symbol {file: $file}) RETURN s.id AS id, s.start AS start, s.end AS end", { file: f.file });
    const seen = new Set();
    for (const line of f.lines) {
      const inner = syms.filter(s => s.start <= line && line <= s.end).sort((a, b) => (a.end - a.start) - (b.end - b.start))[0];
      const key = inner?.id ?? `${f.file}#`;
      if (seen.has(key)) continue;
      seen.add(key);
      touches.push({ file: f.file, symbol: inner?.id ?? null, newFile: false });
    }
    if (!f.lines.length) touches.push({ file: f.file, symbol: null, newFile: false });
  }
  return touches;
}

export function overall(rows) {
  if (rows.some(r => r.verdict === "BLOCK")) return "BLOCK";
  const hasNewTest = rows.some(r => r.verdict === "ALLOW" && r.fn === "(new file)" && isTestFile(r.file));
  if (rows.some(r => r.verdict === "HOLD")) return "HOLD";
  if (!hasNewTest) return "HOLD"; // "no reproduction, no fix": a fix must bring its regression test
  return "ALLOW";
}

export function checkPatch(g, Q, { shakeId, route, diff }) {
  const parsed = parseDiff(diff);
  const touches = toTouches(g, parsed);
  const rows = g.run(Q.gate, { shakeId, touches });
  for (const r of rows) {
    if (r.verdict === "BLOCK" && !r.why.startsWith("edits")) {
      const [e] = g.run(Q.explain_block, { route, file: r.file });
      r.via = e?.via ?? [];
      r.hops = e?.hops ?? [];
    }
  }
  const verdict = overall(rows);
  const note = verdict === "HOLD" && !rows.some(r => r.verdict === "HOLD") ? "no new regression test in the patch" : null;
  return { verdict, note, rows, touches };
}
