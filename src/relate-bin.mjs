// The official Relate CLI binary: `relate` from PATH if it is v1.5.0, otherwise the release binary downloaded
// from GitHub into .cache/bin and checked against the release's SHA256SUMS. Used by `npm run native` and `npm run inspect`.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";

export const VERSION = "1.5.0";
const ASSETS = { "win32-x64": "relate-windows-amd64.exe", "linux-x64": "relate-linux-amd64", "linux-arm64": "relate-linux-arm64",
  "darwin-x64": "relate-darwin-amd64", "darwin-arm64": "relate-darwin-arm64" };

export async function relateBinary() {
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
