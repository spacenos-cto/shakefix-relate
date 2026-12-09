// npm run view: serves this folder on http://localhost:8787 and opens the browser view at /web/.
// Static files only; the graph runs in your browser (Relate WASM).
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
const root = path.resolve(".");
const port = Number(process.env.PORT ?? 8787);
const types = { ".html": "text/html", ".mjs": "text/javascript", ".js": "text/javascript", ".json": "application/json", ".cypher": "text/plain", ".diff": "text/plain", ".md": "text/plain", ".css": "text/css", ".svg": "image/svg+xml", ".jpg": "image/jpeg", ".png": "image/png" };
http.createServer((req, res) => {
  const url = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (url === "/") { res.writeHead(302, { Location: "/web/" }); return res.end(); }
  let file = path.join(root, url);
  if (!file.startsWith(root) || file.includes(`${path.sep}.cache`) || file.includes(`${path.sep}node_modules`)) { res.writeHead(403); return res.end(); }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
  if (!fs.existsSync(file)) { res.writeHead(404); return res.end("not found"); }
  res.writeHead(200, { "Content-Type": types[path.extname(file)] ?? "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
}).listen(port, () => console.log(`ShakeFix + Relate view: http://localhost:${port}/web/  (Ctrl+C to stop)`));
