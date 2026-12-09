// npm run inspect — open the committed single-file Relate store (results/shake-1.rl) with the official Relate CLI
// and ask it the scope question. No `npm run proof` needed. Pass your own Cypher as an argument to ask anything else:
//   npm run inspect -- "MATCH (n) RETURN labels(n)[0] AS label, count(*) AS n ORDER BY n DESC"
import { execFileSync, spawnSync } from "node:child_process";
import { relateBinary } from "./relate-bin.mjs";

const R = await relateBinary();
spawnSync(R, ["telemetry", "off"], { encoding: "utf8" });
const q = process.argv[2] ?? "MATCH (:Shake)-[r:IN_SCOPE]->(f:File) RETURN f.path AS file, r.alsoOn AS alsoDrawnOn ORDER BY size(r.alsoOn) DESC";
console.log(`relate -d results/shake-1.rl --read-only -c "${q}"\n`);
const out = execFileSync(R, ["-d", "results/shake-1.rl", "--read-only", "-c", q], { encoding: "utf8" });
console.log(out.split("\ntimings:")[0]);
