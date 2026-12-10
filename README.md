# ShakeFix: one bug report finds the 1,450 users who saw it and never complained (0 missed)

**Blast-radius tools ask which files. ShakeFix asks which people.**

One user shakes their phone at a wrong price. A throwaway Relate graph joins the code to every user session and build, so the same graph that decides what the AI's fix may touch also finds everyone else who saw that wrong price and said nothing.

| Three numbers | Measured, reproducible |
|---|---|
| **Who else saw the bug?** | Graph: **1,450 found, 0 missed.** Log search: **805 false alarms** (`npm run proof`) |
| **Which screens does a change reach?** | On 11 real fixes, `git grep` **missed 11 of 32** affected screens. Graph: **0 missed** (`npm run baseline`) |
| **Does the graph change what an AI agent ships?** | Same ticket, real agent. Alone: **HOLD**. Graph-gated: **ALLOW on the first check** ([agent-run](agent-run/AGENT_RUN.md)) |

Everything else we measured (35 claims, misses included) is in [CLAIMS.md](CLAIMS.md) and further down.

**Try it in one minute** (Node 20+, git; no keys, no server). The Relate store is committed at [`results/shake-1.rl`](results/shake-1.rl):

```powershell
git clone https://github.com/spacenos-cto/shakefix-relate; cd shakefix-relate; npm ci
npm run inspect   # opens results/shake-1.rl with the official Relate CLI (downloaded and SHA-256 checked) and asks the scope question
```

```
rows[7]{file,alsoDrawnOn}:
  src/frontend/components/ProductPrice/ProductPrice.tsx,["/product/[productId]","/cart/checkout/[orderId]","/"]
  src/frontend/components/Cart/CartDetail.tsx,[]
  ...
```

That first row is the whole idea: the fix may touch 7 files, but one of them also draws 3 other screens, so a patch there waits for a person. Ask the store anything: `npm run inspect -- "MATCH (n) RETURN labels(n)[0] AS label, count(*) AS n"`.

## Use case

A user shakes their phone because a price (or a dose) looks wrong. An AI agent writes the fix in minutes, and nobody checks whether that fix also rewired three other screens. Nobody looks for the hundreds of other users who saw the same wrong number and said nothing.

The relationships that matter: **which screen the user saw → which files and functions draw it → which other screens share those files → which tests guard them → which sessions ran which build and saw that screen.** That chain answers three questions: what may the fix touch, who else saw the bug, and has this been fixed before.

Tested on a real open-source shop, the [OpenTelemetry Astronomy Shop](https://github.com/open-telemetry/opentelemetry-demo) (tag 3.1.0), with one real one-token bug injected into its cart code:

| | Measured (`npm run proof`, [results/RESULTS.md](results/RESULTS.md)) |
|---|---|
| **1 shake found 1,450 silent victims** | out of 1,450 true (0 missed, 0 false alarms after replay), in **under a second** (356 ms in the committed run), one Cypher statement, 4,000 sessions |
| Without the graph | log search: 805 false alarms (64% precision). "Same as the reporter": missed 1,080 of 1,450 (25% recall) |
| **Scope gate on 12 agent fixes** | matched all 12 hand labels written beforehand. With no gate, **4 harmful fixes ship** (one passes the new regression test but shows wrong prices on the product page for 7 of 10 products) |
| **Graph vs `git grep` on 11 real fixes** | "Which screens does this change reach?" One-hop grep **missed 11 of 32 affected screens** and missed the screen the user saw the bug on in **6 of 11** cases. The graph: **0 missed, 0 false alarms** (`npm run baseline`, [below](#graph-vs-plain-text-search-on-11-real-fixes)) |
| **Backtest on 10 real human fixes** from the shop's git history | 3 allowed, 1 held for a human, **6 blocked**: real fixes often reach beyond the path ([MISSES.md](MISSES.md)) |
| **A real agent, with vs without the graph** | same ticket, both fixed the bug. Alone: an extra unrequested change and no test → **HOLD**. With the graph: read its scope, declined the shared file, added a test → **ALLOW on the first check** ([agent-run](agent-run/AGENT_RUN.md)) |
| **Fix precedent** | top match among 22 real past fixes is [#3521](https://github.com/open-telemetry/opentelemetry-demo/pull/3521), the commit that wrote the very line that broke |

## How it uses Relate

- **Mode: in memory.** Every bug report (a "shake") gets its own fresh in-memory Relate graph, using `@relate/relate-wasm` 1.5.0 in-process, with no server. The same code runs in Node, in the browser, in CI and inside the coding agent (MCP).
- **Why this mode:** a shake is a short-lived case: build the graph, answer scope / gate / victims / precedent, export it, delete it. 78 ms end to end, nothing to provision, nothing left behind. When the case closes, the graph is saved to a single-file `.rl` store so it can be inspected later.
- **What the graph models:** two layers joined in Cypher.
  - **Code:** `(:Screen)-[:ENTRY]->(:File)-[:RENDERS]->(:File)-[:EMITS]->(:Element)`, `(:Symbol)-[:IN]->(:File)`, `(:Test)-[:VISITS]->(:Screen)`, `(:File)-[:CALLS_API]->(:ApiRoute)`
  - **Users:** `(:Session)-[:RAN]->(:Build)-[:CHANGED]->(:Symbol)`, `(:Session)-[:STEP]->(:Step)-[:ON]->(:Screen)`
  - **The case:** `(:Shake)-[:SAW]->(:Screen)`, `(:Shake)-[:IN_SCOPE]->(:File)`, `(:Shake)-[:GUARDED_BY]->(:Test)`
  - Every decision is one statement in [`cypher/shakefix.cypher`](cypher/shakefix.cypher) (quantified paths, `ANY SHORTEST`, `COLLECT {}`, vector search plus traversal). Full model in [section 1](#1-relate-and-connected-context-30).

## Setup and run

Prerequisites: Node 20+ and git. No database server, no API keys, no paid services.

```powershell
git clone https://github.com/spacenos-cto/shakefix-relate; cd shakefix-relate
npm ci
npm run proof     # first result in about 30 s: scope, 12 gate verdicts, 1,450 silent victims, precedent
npm run view      # http://localhost:8787/web/ : the same graphs recomputed in your browser by Relate WASM
npm run inspect   # query the committed store results/shake-1.rl with the Relate CLI
npm run native    # optional: rebuild the same graph in a single-file .rl store on the official Relate CLI (downloads v1.5.0, checks SHA-256)
```

**No install at all:** [the live site](https://spacenos-cto.github.io/shakefix-relate/web/) (story, judge tour, live dashboard), [run it on your repo](https://spacenos-cto.github.io/shakefix-relate/web/use.html), the [triage queue](https://spacenos-cto.github.io/shakefix-relate/web/triage.html) and the [Case #1 walkthrough](https://spacenos-cto.github.io/shakefix-relate/web/case.html).

## Where the data lives

- **Persistent Relate store:** [`results/shake-1.rl`](results/shake-1.rl): the single-file Relate store for Case #1 (428 nodes, 547 relationships). Inspect it with the Relate CLI:
  ```powershell
  relate -d results/shake-1.rl --read-only -c "MATCH (s:Shake)-[:IN_SCOPE]->(f:File) RETURN f.path"
  ```
  Or just `npm run inspect`. No `relate` on your PATH? `npm run inspect` / `npm run native` download the official v1.5.0 binary to `.cache/bin/`.
- **The same graph as Cypher text:** [`results/shake-1.graph.cypher`](results/shake-1.graph.cypher) (readable in any editor; `npm run native` rebuilds the `.rl` from it).
- **Inputs:** the shop is cloned at run time (tag 3.1.0) and read into the code graph; past fixes in [`data/precedents.json`](data/precedents.json); the bug and the 12 agent patches in [`fixtures/`](fixtures/).
- **Results:** [`results/`](results/) (`results.json`, `RESULTS.md`, `native.json`).

## Use it on your own repo (2 minutes): [docs/USE.md](docs/USE.md)

This isn't only a demo. The same Relate graph runs on any Next.js or React TypeScript app.

```powershell
npx github:spacenos-cto/shakefix-relate scan                                   # screens, shared components, tests
npx github:spacenos-cto/shakefix-relate scope --screen /cart --component CartItem
npx github:spacenos-cto/shakefix-relate gate  --screen /cart --component CartItem --base origin/main
npx github:spacenos-cto/shakefix-relate check --base origin/main               # blast radius of any branch
```

| Where | How | What happens |
|---|---|---|
| **Terminal** | `bin/shakefix.mjs` (`scan`, `check`, `scope`, `gate`) | ALLOW / HOLD / BLOCK per file and function, with the reason. Exit code 0 / 2 / 1 |
| **CI** | GitHub Action ([action.yml](action.yml)). **See it on a real PR: [spacenos-cto/shakefix-relate/pull/1](https://github.com/spacenos-cto/shakefix-relate/pull/1)** | Every PR gets a blast-radius comment. A PR with `ShakeFix: /cart CartItem` in its description is gated: BLOCK fails the check, HOLD waits for the `shakefix-approved` label |
| **Coding agent** | MCP: `claude mcp add shakefix -- npx github:spacenos-cto/shakefix-relate mcp` | The agent lists screens, asks for its scope, and checks its own patch |
| **Your rules** | `shakefix.json` `{ "protected": ["src/**/dosing/**"] }` | Protected paths always wait for a person |

How we know the generic version is right:

- **Parity on the shop.** The generic scanner ([src/scan.mjs](src/scan.mjs)) reproduces **43/43** answers of the hand-tuned shop graph: scope, guards, all 12 gate verdicts, the 10-fix backtest, every victim count, triage and precedent (`npm run parity`, [scanner-parity.json](results/scanner-parity.json)).
- **A second real app, never tuned for.** On [vercel/commerce](https://github.com/vercel/commerce), with 10 real fixes from its history, each gated on the app as it was at the commit's parent (`npm run backtest:commerce`, [second-app.json](results/second-app.json)):
  - 9 HOLD, 1 BLOCK, about 1 s each.
  - 5 of the 9 HOLDs are in scope and held only because commerce has no tests.
  - 4 are shared footer/navbar code, held with the other screens named.
  - The BLOCK is a miss: the fix changed a child component ([MISSES.md](MISSES.md)).
- **The Action on a real PR: https://github.com/spacenos-cto/shakefix-relate/pull/1** ([workflow](.github/workflows/shakefix-demo.yml), on a copy of the shop's frontend in [`demo/shop/`](demo/shop/SHAKEFIX_DEMO.md)). The PR is candidate patch P03: it fixes the cart price by changing the shared `ProductPrice` formatter. The Action posted its report and gated it **HOLD**, naming the 3 other screens; the check stays red until a person adds the `shakefix-approved` label. The first run also caught a real bug in our `action.yml` (an unquoted `default:` that GitHub refused to parse); fixed in 39194fd.
- **The Action, tested locally** on a git copy of the shop:
  - The good fix passes.
  - A no-test fix and a shared-file fix are held.
  - An off-path fix is blocked.
  - The approval label releases a hold.
  - A PR with no `ShakeFix:` line gets a report only.

### Graph vs plain text search on 11 real fixes

The question every reviewer asks: **which screens does this change reach?** We asked it for the 11 triage cases (Case #1 + 10 real fixes from the shop's git history), three ways (`npm run baseline`, [baseline.json](results/baseline.json), [src/baseline.mjs](src/baseline.mjs)):

- **grep (no graph):** what a developer or agent does by hand. One hop of `git grep`: files that import the changed file, plus files that mention any name it exports. Page files among the hits are screens; a hit on `_app`/`_document` counts as every screen.
- **graph:** the product's own `blast_radius` Cypher statement (what `shakefix check` and the Action run).
- **truth (built without either):** for each page, the files Next.js bundles into it, from the TypeScript compiler's own module resolver (runtime imports only, plus `_app` and `_document`, which wrap every page). We also check the screen where the user **saw** the bug (hand-labelled before the gate ran).

| 11 cases, 32 affected screens | Found | Missed | False alarms | Reached the screen the user saw |
|---|---|---|---|---|
| **One-hop grep** | 21 | **11** | 0 | **5 of 11** |
| Grep repeated until nothing new (about 150 searches per case) | 32 | 0 | **12** | 11 of 11 |
| **Relate graph** (one query, 1–15 ms) | **32** | **0** | **0** | **11 of 11** |

- **Where grep ties:** 5 of 11 cases (#3521, #2660, #2684, #3291, #670). These fixes edit the page file itself, or a file the page imports directly, or `_app`/`_document`.
- **Where grep loses:** a cart-line fix (Case #1, #814, #799) lives 3 imports below the cart page, so one hop finds no screen at all. #633 finds the product and order pages but not the cart page where the bug was. #3739's `Request.ts` reaches every screen only through the cart provider in `_app`.
- **Grepping harder doesn't fix it:** repeated grep finds everything, but common names (`Layout`, `Header`) pull in the whole app (94 files), so it flags every screen every time.
- **Read the limits** in [MISSES.md](MISSES.md#graph-vs-grep-what-the-baseline-does-not-prove). The shop has only 4 screens, and 7 of the 11 fixes really do reach all 4. The truth and the graph both follow imports, so the graph's 0/0 is partly by construction.

## Why Relate made this possible

A server database can't be created and thrown away for every bug report, run inside a coding agent's process, and ship in a browser tab. Relate can, and here is what it costs (`npm run bench`, [bench.json](results/bench.json), median of 25 runs on the build PC):

| Per bug report | Measured |
|---|---|
| **A whole graph per shake**: open a fresh in-process graph, load 428 nodes / 547 relationships of code, compute the scope | **56 ms** |
| **Gate one agent patch** (one Cypher statement) | **1.6 ms** |
| Export the shake's graph to one file / close and delete it | 16 ms / 1.6 ms |
| **The whole lifecycle**, open to delete | **78 ms** |
| Servers to run / network calls | **0 / 0** (one process; the engine is a 7 MB WASM module) |
| Same Cypher on the native CLI and a single-file `.rl` store | **26/26** verdicts identical ([native.json](results/native.json)) |
| Code + users in one query: which sessions drew the broken function | 1,450 found, 0 missed, **under a second** over 167,508 relationships |
| Vector search + traversal in one statement | finds the real fix (#3521) that wrote the broken line |

- **One graph per bug report** is the unit of work: built when the shake arrives, deleted when the case closes. Nothing shared, nothing to migrate, nothing left behind.
- **The agent asks the graph itself** over MCP ([`src/mcp-server.mjs`](src/mcp-server.mjs)): the Cypher verdict decides, a person approves anything on HOLD.
- **Same engine everywhere**: Node, the browser ([live](https://spacenos-cto.github.io/shakefix-relate/web/)), the Relate CLI. The shake logic is one portable module ([`src/core.mjs`](src/core.mjs)): JSON in, verdict and victim list out.

### Could an embedded SQL database do it? Yes, and faster. We measured it.

We rewrote the same questions in SQLite ([`sql/shakefix.sql`](sql/shakefix.sql), recursive SQL) and ran both on identical data (`npm run compare`, [compare-sqlite.json](results/compare-sqlite.json)). **Every answer matched**: scope, guard tests, all 12 gate verdicts, the blocked-file paths and all 1,573 victim candidates.

| ms, median | Relate (WASM) | SQLite (WASM) | SQLite (native) |
|---|---|---|---|
| Per bug report: open, load code, scope, gate 3 patches, close | 62 | **32** | 16 |
| Gate one patch, with the "why blocked" path | **1.8** | 7.5 | 4.0 |
| Silent-victim query over 4,000 sessions | 301 | **27** | 14 |
| Load code + 4,000 sessions | 8,409 | **288** | 164 |

**So Relate is not the fastest engine for this; SQLite is quicker at bulk loads and big scans.** Neither side was tuned (our Relate loader uses one `UNWIND … MATCH` per batch; a bulk import was not tried). Relate's case here is fit, not speed:

- **Paths are the language.** "What may this fix touch" and "why is this blocked" are `-[:RENDERS]->*` and `ANY SHORTEST` in Cypher. In SQL the shortest-path explanation alone is 12 lines of recursive CTE, and the first version we wrote had a cycle-check bug that cut a real path.
- **No schema.** The Cypher needs none; the SQL needs 20 lines of table definitions before the first question.
- **Vectors and paths in one statement.** The fix-precedent search (vector index + traversal) has no core-SQLite equivalent without an extension.
- **Built for agents.** An agent skill, MCP access and the same Cypher on disk (`.rl`) and in the browser.

---

## The story in 4 lines

1. **Margaret's problem, in a real app.** ShakeFix ([GitLab "Life After Code" winner](#where-this-comes-from)) lets a user report a bug by shaking the phone; agents fix it. Here, a shopper sees `$350.95` on a cart line for a `$349.95` telescope (`Math.floor` became `Math.ceil` in [`CartItem.tsx`](fixtures/bug.diff)).
2. **The agent proposes; the graph decides.** Every shake gets its own throwaway Relate graph: *screen the user saw → component they pointed at → files → functions → tests*. A fix may only touch that path. Shared files go to a human with the other screens named. Everything else is blocked, with the path shown.
3. **The silent ones.** One Cypher statement joins the code layer (which function changed, which screens draw it) to the runtime layer (which build each session ran, which screens it saw). It returns every other session that saw the same broken line, so they get a notice instead of quietly leaving.
4. **Delete when done.** The per-shake graph file is deleted when the case closes ([results](results/RESULTS.md#the-shake)).

---

## 1. Relate and connected context (30)

**Two layers, one graph, joined in Cypher.**

```
CODE layer (static analysis of the real shop, TypeScript compiler API)
  (:Screen)-[:ENTRY]->(:File)-[:RENDERS]->(:File)-[:EMITS]->(:Element)
  (:Symbol)-[:IN]->(:File)   (:Test)-[:VISITS]->(:Screen)   (:Test)-[:CHECKS]->(:Element)
  (:File)-[:CALLS_API]->(:ApiRoute)-[:HANDLED_BY]->(:File)-[:CALLS_RPC]->(:Service)-[:OWNS]->(:File)

RUNTIME layer (sessions on the shop)
  (:Build)-[:CHANGED {change}]->(:Symbol)
  (:Session)-[:RAN]->(:Build)   (:Session)-[:STEP]->(:Step)-[:ON]->(:Screen)
  (:Step)-[:NEXT]->(:Step)      (:Step)-[:SHOWED {quantity}]->(:Product)

PER-SHAKE graph (thrown away when the case closes)
  (:Shake)-[:SAW]->(:Screen)  (:Shake)-[:POINTED_AT]->(:Element)
  (:Shake)-[:IN_SCOPE {alsoOn}]->(:File)  (:Shake)-[:GUARDED_BY]->(:Test)
  (:Precedent)-[:TOUCHED]->(:File)
```

**The graph does the thinking.** Every decision is a named statement in [`cypher/shakefix.cypher`](cypher/shakefix.cypher):

| Question | Statement | Relate features it uses |
|---|---|---|
| What may the fix touch? | `scope` | quantified paths `-[:RENDERS]->*`, `COLLECT {}` subquery per file for "also drawn on" |
| Is this patch allowed? | `gate` | one row per touched function, `CASE` rules; no AI in the decision |
| How is a blocked file connected? | `explain_block` | `ANY SHORTEST` over 6 relationship types |
| Who else saw it? | `silent_victims` | code → build → session → screen join, `EXISTS {}`, `<-[:RENDERS]-*` |
| Has this been fixed before? | `precedent` | **vector index + `SEARCH ... SCORE AS` + traversal in one statement** |

**Relate mode: in memory.** Each bug report gets its own in-memory Relate graph, because a shake is a short-lived case: build, answer, export, delete. The saved graph is [`results/shake-1.graph.cypher`](results/shake-1.graph.cypher); `npm run native` loads it into a single-file `.rl` store and gets the same verdicts.

**Relate-specific:**
- **Embedded, in-process, zero setup:** the official `@relate/relate-wasm` 1.5.0 build runs the same engine in Node and in the browser ([`src/db.mjs`](src/db.mjs), [`web/app.mjs`](web/app.mjs)).
- **Throwaway graph per shake:** a fresh in-memory graph per case, exported as one file (`shakes/shake-1.cypher`) and deleted on close. `npm run native` puts the same graph in a real single-file `.rl` store with the Relate CLI and gets identical verdicts. The archived copy for you: [`results/shake-1.graph.cypher`](results/shake-1.graph.cypher).
- **Agent access:** an MCP server ([`src/mcp-server.mjs`](src/mcp-server.mjs), registered in [`.mcp.json`](.mcp.json)) gives a coding agent `shake_scope`, `check_patch` and read-only `cypher_read`; the [skill](skills/shakefix-relate/SKILL.md) tells it to ask the graph before proposing.
- **Browser (WASM):** [`web/`](web/) loads the same loaders, gate code and Cypher file and recomputes the scope, all 12 verdicts, the 1,450 victims and the precedent search in the tab. You can paste your own diff.

## 2. Functionality and completeness (25)

| Command | What it does |
|---|---|
| `npm run proof` | Clones the shop (pinned commit), injects the bug, builds both layers, runs the shake, the gate over 12 patches, the real-history backtest, silent victims vs ground truth vs baselines, the precedent search; writes [`results/`](results/) |
| Triage queue ([live](https://spacenos-cto.github.io/shakefix-relate/web/triage.html)) | 11 cases (case #1 + the 10 real past fixes), each opened as its own Relate graph and gated in the tab in about a second: ready to ship / waiting for a person / back to the agent, with the reason and the exposure (sessions that drew that component) |
| `npm run view` | `http://localhost:8787/web/`: everything recomputed live on Relate WASM |
| `npm run gate -- fixtures/patches/P03.diff` | Gate any unified diff from the terminal (exit code 1 on BLOCK) |
| `npm run mcp` | MCP server for coding agents (`claude mcp add shakefix-relate -- node src/mcp-server.mjs`) |
| `npm run native` | Same per-shake graph in a real single-file `.rl` store via the official Relate CLI (uses `relate` on PATH, or downloads the v1.5.0 release binary and checks its SHA-256); runs the gate Cypher natively: **26/26 verdicts identical to WASM** ([native.json](results/native.json)); deletes the `.rl` when done |
| `npm run precedents` | Re-reads the shop's real fix history into `data/precedents.json` |

**Portable core:** the shake logic lives in [`src/core.mjs`](src/core.mjs): plain JSON in (shake payload, diff), plain JSON out (scope, verdict with paths, victim candidates). No filesystem, no server; the host passes a Relate WASM graph factory, the Cypher file as text and the code graph as JSON. The CLI (`npm run gate -- <diff> --json`), the MCP server and `npm run proof` all call it.

Outputs: [RESULTS.md](results/RESULTS.md), [results.json](results/results.json) (every number + every Cypher statement with timing), [notices.csv](results/notices.csv) (the 1,450 people to tell), [shake-1.payload.json](results/shake-1.payload.json), [shake-1.graph.cypher](results/shake-1.graph.cypher).

## 3. Usefulness (20)

- **Who:** a small team shipping a consumer app with AI-written fixes (ShakeFix's users), and the people who use that app.
- **Pain 1, AI fixes that wander.** An agent told "make the test pass" will patch a shared formatter, weaken a test or "drive-by" refactor. In our run, with no gate, 4 of 12 proposed fixes would ship harm. P03 passes the new test and every cart line, yet would show wrong prices for 7 of 10 products on the product page. Only the graph says why it's risky: `ProductPrice.tsx` is drawn on 3 other screens.
- **Pain 2, the people who don't complain.** For every user who reports, many just leave. Here one shake surfaced 1,450 people who saw the same wrong price. Each gets a plain notice: "your cart showed $66.85; the right price is $65.85, and checkout always charged the right amount." In the full ShakeFix, this list feeds the existing call-back step from our GitLab entry, so a person approves and each silent victim is told. (That code is not in this repo; see [Where this comes from](#where-this-comes-from).)
- **Human in charge:** ALLOW ships, HOLD waits for a person (with the reason), BLOCK goes back to the agent. The agent never decides its own scope.
- **When the data is sensitive (health, money, privacy).** A wrong price or a privacy switch that lies can become a regulator's question: who was affected, what changed, who approved it? (GoodRx agreed to a [$1.5M FTC civil penalty](https://www.ftc.gov/news-events/news/press-releases/2023/02/ftc-enforcement-action-bar-goodrx-sharing-consumers-sensitive-health-info-advertising) in 2023 for sharing health data it promised not to.) The graph answers all three: the exact affected sessions; each AI patch's verdict and the path behind it; and a named person approving anything shared or off the path. Relate keeps it practical: the graph runs inside the app or the browser, so session data isn't copied into a separate database service, and each case is one file you can keep as the record or delete on schedule. It shortens how long a bug hurts people unnoticed and documents the response; it is not a legal shield or legal advice.

## 4. Documentation and reproducibility (15)

- One command, pinned inputs: shop tag + commit checked at start, seeded session generator, labels committed before the gate runs.
- [CLAIMS.md](CLAIMS.md): one link per claim. [MISSES.md](MISSES.md): what failed or is weak. [WILL_NOT_DO.md](WILL_NOT_DO.md): limits by design.
- How each number is made: [`src/proof.mjs`](src/proof.mjs) (pipeline), [`src/oracle.mjs`](src/oracle.mjs) (ground truth: runs the real buggy and original code on every cart view, no graph), [`src/codegraph.mjs`](src/codegraph.mjs), [`src/sessions.mjs`](src/sessions.mjs).
- **The sessions are simulated**, from the shop's own load generator (same tasks, weights, products, quantities, waits). Exactly how, and two deviations: [`src/sessions.mjs`](src/sessions.mjs) and [MISSES.md](MISSES.md).

## 5. Creativity (10)

- **A bug report becomes a query.** The shake already knows the screen, the element and the component stack; the graph turns that into an allow-list for the fixer and a victim list for support.
- **Victims by code path and build, not by log lines.** A log search for the cart API over-counts by 805 because every screen's header calls that API; the graph knows which screens actually draw the broken function and which build each session ran (old tabs keep old code).
- **The graph also checks the AI against history:** the precedent search found the very commit that wrote the broken line.

---

## Where this comes from

ShakeFix (shake → agents fix → Second Opinion → ship → the user is asked "fixed?") was built before this hackathon for GitLab's "Life After Code" contest, where it won *Best Hands-off Agent*. **None of its code is in this repository.** Everything here was written from 8 Dec 2026 for Relate: the code graph, the per-shake scope gate, the silent-victim search, the precedent search, the browser view and the MCP server. ShakeFix's measured shake-to-fix time (24 min 51 s) is quoted, not re-run.

## Credits and licence

Our code: Apache-2.0 ([LICENSE](LICENSE), [NOTICE](NOTICE)). App under test: OpenTelemetry Demo, Apache-2.0, cloned at run time; a copy of its frontend (with the Case #1 bug injected) is in [`demo/shop/`](demo/shop/SHAKEFIX_DEMO.md) with its licence, only for the GitHub Action demo. Engine: [Relate](https://github.com/relatedb/relate) by Neo4j, Apache-2.0. Comparison only: SQLite (`node:sqlite`) and [sql.js](https://github.com/sql-js/sql.js) (MIT).
