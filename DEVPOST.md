# Devpost submission text (paste into the form)

## Project name (Devpost limit 60 characters; this is 58)
ShakeFix: finds the 1,450 users who saw the bug (0 missed)

Long form, for the README and video: ShakeFix: one bug report finds the 1,450 users who saw it and never complained (0 missed)

## Tagline
Blast-radius tools ask which files. ShakeFix asks which people.

## Elevator pitch (Devpost limit 200 characters; this is 171)
Blast-radius tools ask which files. ShakeFix asks which people: one bug report becomes a Relate graph that finds the 1,450 users who saw it and never complained. 0 missed.

## Image gallery (upload in this order; the first is the cover)
Files in `Hackathons/Relate_Neo4j/video/gallery/` (1920x1280, 3:2, JPG; upload these 15; skip 03-one-token-bug, 06a-home-story and 12-end-card). File → caption:

| File | Caption |
|---|---|
| 02-margaret-50mg-vs-50mcg | Margaret's app says 50 mg. Her bottle says 50 mcg. She shakes. (Illustration) |
| 00-cover-1450-saw-it | One user shook their phone. 1,450 others saw the same bug and said nothing. The graph found all of them. |
| 04-scope-graph | Her shake becomes a graph: the only path a fix may touch. |
| 01-1450-silent-victims | 4,000 sessions, one cell each: 1,450 saw the wrong price. 0 missed. |
| 05-gate-holds-p03 | Passes its own test, breaks 3 other screens. Held for a human. |
| 06-harmful-fixes-4-vs-0 | No gate: 4 harmful fixes ship. With the graph: 0. |
| 06a2-home-dashboard | Live dashboard: 11 cases, 11 Relate graphs, computed in your browser. |
| 06b-triage-queue | Triage: ship it, wait for a person, or back to the agent. |
| 06c-use-on-your-repo | Not a demo: one command on your own repo. |
| 06d-tested-on-real-code | Tested on real code, misses included. |
| 07-real-agent-hold-vs-allow | Same agent, same ticket. Alone: HOLD. With the graph: ALLOW. |
| 08-why-relate-78ms | A whole database per bug report, in 78 ms. Then it's gone. |
| 09-found-vs-truth | Log search: 805 false alarms. The graph: 0. |
| 10-victim-notice | Everyone who saw it gets told. |
| 11-fix-precedent-3521 | It even finds the commit that wrote the broken line. |

## About the project

Margaret is 78. Her pharmacy app says her thyroid pill is **50 mg**. The bottle says **50 mcg**, a thousand times less. She won't file a bug report. She'll shake her phone once, and quietly stop trusting the app.

An AI agent will fix that bug in minutes. But nobody will ask the question that matters most: **how many other Margarets saw the same wrong dose and said nothing?** Blast-radius tools ask which files. **ShakeFix asks which people.**

| Three numbers | Measured, reproducible |
|---|---|
| Who else saw the bug? | Graph: **1,450 found, 0 missed.** Log search: **805 false alarms** |
| Which screens does a change reach? | On 11 real fixes, `git grep` **missed 11 of 32** affected screens. Graph: **0 missed** |
| Does the graph change what an AI agent ships? | Same ticket, real agent. Alone: **HOLD**. Graph-gated: **ALLOW on the first check** |

*(Margaret is an illustration; the error type is very real. Patient data isn't public, so every number above is measured on a real open-source shop with the same kind of one-word bug: a $349.95 telescope shown as $350.95.)*

**Try it in one minute** (no keys, no server; the Relate store is committed at `results/shake-1.rl`):
```
git clone https://github.com/spacenos-cto/shakefix-relate; cd shakefix-relate; npm ci
npm run inspect
```
It opens the store with the official Relate CLI and shows the 7 files a fix may touch, and the one that also draws 3 other screens.

### Inspiration
Margaret's shake leaves two bad things behind:
1. **An AI agent fixes the bug and keeps going.** Nobody checks whether the "fix" also rewired three other screens.
2. **Nobody looks for the other Margarets.** For every person who shakes, hundreds saw the same wrong number and said nothing.

ShakeFix already turns a shake into a fix (it won Best Hands-off Agent at GitLab's "Life After Code" hackathon). Relate let us answer the two questions it left open.

### What it does
Every shake gets its own tiny Relate graph: the screen she saw, the code that drew it, the functions, the tests. Then the graph answers three questions:

- **What may the fix touch?** Every file and function in the agent's patch gets a verdict: **ALLOW** (on the path, this screen only), **HOLD** (shared with other screens, a person decides) or **BLOCK** (off the path, with the path shown). On 12 AI-proposed fixes it matched all 12 labels we wrote beforehand. With no gate, 4 harmful fixes ship. With the graph: 0.
- **Who else saw it?** One Cypher query joins the code to every session's screens and build: **1,450 silent victims found, 0 missed, under a second.** Log search raised 805 false alarms. "People like the reporter" missed 1,080.
- **Has this been fixed before?** Vector search plus traversal in one statement finds the real commit that wrote the broken line.

**Measured against plain text search:** on 11 real fixes, one-hop `git grep` missed 11 of 32 affected screens (and the screen the user saw in 6 of 11); the Relate graph missed 0, with 0 false alarms (`npm run baseline`).

**And you can use it on your own repo today.** One command scans any Next.js or React app. A GitHub Action puts a verdict on every pull request (BLOCK fails the check, HOLD waits for a person's label). See it on a real PR: https://github.com/spacenos-cto/shakefix-relate/pull/1 An MCP server lets your coding agent ask for its scope and check its own patch. A `shakefix.json` lists the code that always needs a human: doses, payments, auth.

### How we built it
- **The code layer:** the TypeScript compiler API reads the app into Relate: screens, components, files, functions, tests and API routes.
- **The user layer:** sessions from the shop's own load model, plus which build each session ran.
- **One engine everywhere:** Relate's WASM build runs in Node, in the browser, in CI and inside the agent. Every decision is one Cypher statement.
- **Ground truth:** we replay the real original and buggy code on every cart view, without the graph.

We proved it on the most-used open-source demo app, the OpenTelemetry Astronomy Shop, with the same kind of one-word bug: `Math.floor` became `Math.ceil`, so a $349.95 telescope shows $350.95. Then we pointed it at **vercel/commerce**, an app it had never seen.

### Why Relate
- **A whole database per bug report:** open, load, scope, gate, export, delete in **78 ms**. No server. Try that with a database you have to provision.
- **1.6 ms** to judge one AI patch.
- **26/26** identical verdicts in the browser and on the native CLI with a single `.rl` file.
- **The honest bit:** we rewrote it all in SQLite too. Same answers, and SQLite was faster at bulk loading. Relate wins on fit:
  - "Why is this blocked?" is one `ANY SHORTEST` clause instead of 12 lines of recursive SQL.
  - No schema.
  - Vectors and paths in one statement.
  - It runs inside the agent over MCP.

### Why it matters for health and money apps
When the data is sensitive, a bug becomes three questions from a regulator: **who was affected, what changed, and who approved it?** (GoodRx agreed to a $1.5M FTC penalty in 2023 over health data.) The graph answers all three:
- **Who:** the exact sessions.
- **What:** every patch gated with its path, one file per case.
- **Who approved:** HOLD means a named person decides.

Not a legal shield, just a much better paper trail.

### Challenges
- **"Who else saw it" is easy to over-count.** Every screen's header calls the cart API, so log search finds everyone. The graph knows which screens actually draw the broken function, and in which build.
- **Going from demo to product broke things.** Real apps used tsconfig `@/` paths and App Router layouts, and our first generic scanner tripped on both. We fixed them and checked that the generic version still gives 43 of 43 identical answers on the shop.

### What we learned
Real human fixes wander. On 10 real fixes from the shop's history, the gate allowed 3, held 1 and blocked 6. On vercel/commerce it held 9 and blocked 1, and that 1 was a fix a person would have allowed. A strict gate needs a fast "a person approves" lane, not just a wall. All misses are published in MISSES.md.

### What's next
- Widen the scope to the component's own children.
- Vue and Svelte support.
- An npm release.
- Wire the verdicts into ShakeFix's call-back flow, so the silent victims are told automatically once the fix ships.

## Built with
relate, neo4j, cypher, webassembly, javascript, node.js, typescript, next.js, react, opentelemetry, mcp, github-actions, github-pages

## Relate features used
- `@relate/relate-wasm` 1.5.0: the same embedded engine in Node, the browser, CI and the agent, in-process, no server
- One throwaway graph per shake (fresh in-memory database, exported to one file, deleted on close)
- Native CLI + single-file `.rl` store: the same per-shake graph and gate Cypher on Relate CLI 1.5.0, 26/26 identical verdicts
- Cypher: quantified path patterns (`-[:RENDERS]->*`, `->+`, `{0,1}`), `ANY SHORTEST`, `COLLECT {}` / `COUNT {}` / `EXISTS {}` subqueries, `UNWIND` bulk loads, `MERGE`, indexes
- Vector index + `SEARCH ... VECTOR INDEX ... SCORE AS` combined with traversal in one statement
- Agent access over MCP (our server wrapping Relate) + an agent skill file

## Third-party tools and data
- OpenTelemetry Demo "Astronomy Shop" (Apache-2.0): the app under test, cloned at run time; a copy of its frontend sits in `demo/shop/` (with its licence) so the GitHub Action can gate real pull requests
- vercel/commerce (MIT): second app for the backtest, cloned at run time, not redistributed
- TypeScript compiler API (Apache-2.0): static analysis
- SQLite (`node:sqlite`) and sql.js: only for the side-by-side comparison
- HyperFrames (video), Playwright (screenshots): only for the demo video and gallery
- Node.js, git, GitHub Actions, GitHub Pages

## AI tools used
- ElevenLabs (voice "Ryan"): the demo video's voiceover
- No AI model runs inside the product: every verdict and every victim comes from Cypher; embeddings are local character trigrams

## Prior work disclosure
ShakeFix's base (shake SDK, GitLab agents, Second Opinion) was built before 11 Nov 2026 for GitLab's "Life After Code" hackathon. **None of that code is in this repository.** Everything here (code graph, generic scanner, per-shake scope gate, silent-victim search, precedent search, browser view, triage, CLI, GitHub Action, MCP server) is new work started on 8 Dec 2026. ShakeFix's measured shake-to-fix time (24 min 51 s) is quoted from that project, not re-run.

## Links
- Try it (no install): https://spacenos-cto.github.io/shakefix-relate/web/
- Run it on your repo: https://spacenos-cto.github.io/shakefix-relate/web/use.html
- Repo (topic `relate`): https://github.com/spacenos-cto/shakefix-relate
- The GitHub Action on a real PR: https://github.com/spacenos-cto/shakefix-relate/pull/1
- Video: https://youtu.be/4AQUQqbiqfU

## YouTube (upload `Hackathons/Relate_Neo4j/video/ShakeFix-Relate_demo_FINAL_product_2026-12-09.mp4`, 1:59, unlisted or public)
**Title:** ShakeFix + Relate: one shake, the graph decides (Relate Hackathon)

**Description:**
AI fixes your bug in minutes, then quietly breaks three other screens. ShakeFix + Relate gives every bug report its own throwaway graph: it decides what an AI fix may touch, and finds everyone who saw the bug and said nothing (1,450 found, 0 missed).

Try it in your browser: https://spacenos-cto.github.io/shakefix-relate/web/
Run it on your repo: https://spacenos-cto.github.io/shakefix-relate/web/use.html
Code: https://github.com/spacenos-cto/shakefix-relate

Built on Relate, the embedded graph database. Margaret is an illustration; every number is measured on the open-source OpenTelemetry Astronomy Shop.

0:00 Margaret's 50 mg
0:23 One shake, one graph
0:46 The AI proposes, the graph decides
1:03 Who else saw it?
1:22 Why Relate, and run it on your repo
1:47 For Margaret
