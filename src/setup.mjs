// Step 0: fetch the real app under test (OpenTelemetry Astronomy Shop demo, Apache-2.0) at a pinned
// commit, then inject ONE bug: a single-token rounding slip in the cart line price.
// Nothing is re-hosted: the demo is cloned from GitHub into .cache/ (git-ignored).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// resolved from this file, so tools work from any working directory (e.g. an MCP server started by an agent)
export const DEMO_DIR = fileURLToPath(new URL("../.cache/otel-demo", import.meta.url));
export const DEMO_TAG = "3.1.0";
export const DEMO_SHA = "dedc0178918e260823323b8d95005a8cb924b007";
export const BUG_FILE = "src/frontend/components/CartItems/CartItem.tsx";
export const BUG_GOOD = "Number(priceUsd.units) * quantity + Math.floor(totalNanos / 1_000_000_000)";
export const BUG_BAD = "Number(priceUsd.units) * quantity + Math.ceil(totalNanos / 1_000_000_000)";

const git = (...args) => execFileSync("git", args, { cwd: DEMO_DIR, encoding: "utf8" }).trim();

export function setup({ quiet = false } = {}) {
  const say = (...a) => { if (!quiet) console.log(...a); };
  if (!fs.existsSync(path.join(DEMO_DIR, ".git"))) {
    say(`Cloning open-telemetry/opentelemetry-demo ${DEMO_TAG} (shallow, ~1 min)...`);
    fs.mkdirSync(path.dirname(DEMO_DIR), { recursive: true });
    execFileSync("git", ["-c", "core.autocrlf=false", "-c", "advice.detachedHead=false", "clone", "-q", "--depth", "1", "--branch", DEMO_TAG,
      "https://github.com/open-telemetry/opentelemetry-demo", DEMO_DIR], { stdio: "inherit" });
  }
  const sha = git("rev-parse", "HEAD");
  if (sha !== DEMO_SHA) throw new Error(`Expected demo commit ${DEMO_SHA}, found ${sha}`);
  const file = path.join(DEMO_DIR, BUG_FILE);
  const src = fs.readFileSync(file, "utf8");
  if (src.includes(BUG_GOOD)) {
    fs.writeFileSync(file, src.replace(BUG_GOOD, BUG_BAD));
    say(`Injected bug in ${BUG_FILE}: Math.floor -> Math.ceil (see fixtures/bug.diff)`);
  } else if (!src.includes(BUG_BAD)) {
    throw new Error(`Could not find the line to inject the bug into in ${BUG_FILE}`);
  }
  return { sha };
}

// The untouched original file, straight from git (used by the ground-truth oracle).
export function originalSource(relPath) {
  return git("show", `HEAD:${relPath}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  setup();
  console.log("Setup done.");
}
