// Dump a whole Relate graph as ONE Cypher CREATE statement (a portable, diffable file).
// With the Relate CLI it loads straight into a single-file store:  relate -d shake-1.rl -f shake-1.cypher
const lit = v => {
  if (v === null || v === undefined) return "null";
  if (typeof v === "string") return `'${v.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return `[${v.map(lit).join(", ")}]`;
  throw new Error(`cannot export value ${JSON.stringify(v)}`);
};
const props = p => {
  const e = Object.entries(p ?? {}).filter(([, v]) => v !== null && v !== undefined);
  return e.length ? ` {${e.map(([k, v]) => `${k}: ${lit(v)}`).join(", ")}}` : "";
};

export function exportCypher(g, header = "") {
  const nodes = g.run("MATCH (n) RETURN id(n) AS id, labels(n) AS labels, properties(n) AS props ORDER BY id");
  const rels = g.run("MATCH (a)-[r]->(b) RETURN id(a) AS a, id(b) AS b, type(r) AS type, properties(r) AS props");
  const parts = [
    ...nodes.map(n => `(n${n.id}${n.labels.map(l => `:${l}`).join("")}${props(n.props)})`),
    ...rels.map(r => `(n${r.a})-[:${r.type}${props(r.props)}]->(n${r.b})`),
  ];
  return `${header}CREATE\n  ${parts.join(",\n  ")};\n`;
}
