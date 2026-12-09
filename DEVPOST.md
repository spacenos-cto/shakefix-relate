# Devpost submission text (paste into the form)

## Project name
ShakeFix + Relate

## Tagline
One shake. The graph decides.

## Elevator pitch (Devpost limit 200 characters; this is 175)
A user shakes their phone at a wrong price. A throwaway Relate graph decides what the AI fix may touch, then finds everyone who saw it and said nothing: 1,450 found, 0 missed.

## Image gallery (upload in this order; the first is the cover)
Files in `Hackathons/Relate_Neo4j/video/gallery/` (1920x1280, 3:2, JPG; 17 images). File → caption:

| File | Caption |
|---|---|
| 01-1450-silent-victims | One shake. 1,450 silent victims found. Zero missed. |
| 02-margaret-50mg-vs-50mcg | Margaret, 78: her app says 50 mg, the bottle says 50 mcg. She shakes. (Illustration) |
| 03-one-token-bug | One token of real code: floor became ceiling. |
| 04-scope-graph | The shake becomes a graph: the only path a fix may touch. |
| 05-gate-holds-p03 | Passes its own test, breaks 3 other screens. Held for a human. |
| 06-harmful-fixes-4-vs-0 | No gate: 4 harmful fixes ship. With the graph: 0. |
| 06a-home-story | The live site: the scope gate for AI-written fixes, with a terminal, PR and agent preview. |
| 06a2-home-dashboard | Live dashboard: 11 cases, each its own Relate graph, computed in your browser in under a second. |
| 06b-triage-queue | Triage: 11 cases, each its own Relate graph. Ship, wait for a person, or back to the agent. |
| 06c-use-on-your-repo | Not just a demo: run it on your own repo. Copy one command; terminal, GitHub Action or MCP. |
| 06d-tested-on-real-code | Tested on real code: 43/43 parity, and 10 real fixes on vercel/commerce, misses included. |
| 07-real-agent-hold-vs-allow | A real agent, same ticket. Alone: HOLD. With the graph: ALLOW, first check. |
| 08-why-relate-78ms | Why Relate: a whole graph per bug report in 78 ms. No server. |
| 09-found-vs-truth | Log search: 805 false alarms. The graph: 0 false, 0 missed. |
| 10-victim-notice | Every silent victim gets told: what they saw and the right price. |
| 11-fix-precedent-3521 | It even finds the real commit that wrote the broken line. |
| 12-end-card | ShakeFix + Relate. One shake. The graph decides. |

## About the project

### Inspiration
Margaret is 78. Her pharmacy app shows her thyroid pill as "50 mg". The bottle says 50 mcg, a thousand times less. (An illustration, but a real class of medication error.) She won't file a bug report; she shakes her phone, and for every person like her who reports something, many more just stop trusting the app.

Two things go wrong after that. When an AI agent fixes the bug, nobody checks that the fix stayed on the bug. And nobody goes looking for everyone else who saw the same wrong number. ShakeFix (our earlier project) turned a phone shake into an AI fix; this entry adds the missing piece: a graph that knows what the user saw, what code drew it, and who else saw it.

Patient data and real health-app code aren't public, so we proved the machinery on the most-used open-source demo app with a realistic traffic model, the OpenTelemetry Astronomy Shop, with the same kind of one-word bug.

### What it does
Tested on the real OpenTelemetry Astronomy Shop (tag 3.1.0) with one real one-token bug in its cart (`Math.floor` → `Math.ceil`; a $349.95 telescope shows $350.95):
- **Scope gate.** Each shake gets its own throwaway Relate graph: screen → component pointed at → files → functions → tests. An agent's diff is checked by one Cypher statement: ALLOW (on the path, only this screen), HOLD (shared with other screens, a human approves, screens named), BLOCK (off the path or edits a guard test, path shown). On 12 proposed fixes it matched all 12 labels written beforehand; with no gate, 4 harmful fixes would ship, including one that passes the new test but shows wrong prices on the product page for 7 of 10 products.
- **Silent victims.** One Cypher statement joins the code layer (which function changed, which screens draw it) with the runtime layer (each session's build and screens). 1 shake found **1,450 silent victims of 1,450 (0 missed, 0 false alarms after replay) in under a second**. Without the graph: log search had 805 false alarms; "same as the reporter" missed 1,080. In the full ShakeFix, this list feeds the existing call-back step from our GitLab entry, so a person approves and each silent victim is told.
- **Fix precedent.** Vector search + traversal in one statement over 22 real past fixes; the top hit is the real commit (#3521) that wrote the line that broke.
- **A real agent, with and without the graph.** Two fresh Claude agents got the same ticket. Both fixed the bug. Alone, the agent also changed code nobody asked for and wrote no test: HOLD. With the graph, it asked for its scope first, left the shared price file alone ("the gate would HOLD it for a human"), added a regression test, and got ALLOW on the first check.
- **A triage queue.** Every shake is a case with its own graph. The queue (https://spacenos-cto.github.io/shakefix-relate/web/triage.html) opens 11 of them, our measured case plus the 10 real past fixes, and gates them in the browser in about a second: 4 ready to ship, 1 waiting for a person, 6 back to the agent, each with the reason and how many sessions saw that component.
- **A product you can use on your own repo today.** The same Relate graph runs on any Next.js or React TypeScript app. `npx github:spacenos-cto/shakefix-relate scan` shows your screens and shared components. `scope` and `gate` judge a fix (exit codes for CI). `check` shows the blast radius of any branch. A GitHub Action comments on every PR and gates PRs that name their bug (`ShakeFix: /cart CartItem`): BLOCK fails, HOLD waits for a `shakefix-approved` label. An MCP server lets Claude Code or Cursor ask for its scope and check its own patch. A `shakefix.json` lists paths that always need a person (dosing, payments, auth). The generic scanner reproduces 43 of 43 answers of our hand-tuned shop graph. On a second real app it was never tuned for (vercel/commerce, 10 real fixes) it ran in about a second per fix. Guide: https://github.com/spacenos-cto/shakefix-relate/blob/main/docs/USE.md
- **We publish misses:** on 10 real human fixes from the shop's history the gate allowed 3, held 1, blocked 6. The agent run is one run each, and no BLOCK happened in it. On vercel/commerce the gate blocked 1 of 10 real fixes that a person would allow (it changed a child of the component we named), and it held 5 more only because that repo has no tests.

### Why Relate
A server database can't be created and thrown away for every bug report, run inside a coding agent's process, and ship in a browser tab. Measured: a whole graph per bug report (open, load 428 nodes of code, scope, gate, export, delete) takes **78 ms**; judging one patch takes **1.6 ms**; **0 servers**; the same Cypher on the native CLI and a single-file `.rl` store gives **26/26** identical verdicts. We also rewrote the same questions in SQLite: every answer matched, and SQLite was faster at bulk loads and big scans (Relate won only the gate itself). Relate's case is fit, not speed: paths and shortest-path explanations are one clause in Cypher instead of recursive SQL, no schema, vectors and paths in one statement, and agent access over MCP. All numbers are in the repo.

### Why it matters when the data is sensitive (health, money, privacy)
A wrong price or a privacy switch that lies is not just a bug; it can become a regulator's or a lawyer's question: who was affected, what did you change, and who approved it? GoodRx agreed to a $1.5M FTC civil penalty in 2023 for sharing health data it had promised not to share (https://www.ftc.gov/news-events/news/press-releases/2023/02/ftc-enforcement-action-bar-goodrx-sharing-consumers-sensitive-health-info-advertising). ShakeFix + Relate answers those three questions from the graph:
- **Who was affected:** the exact sessions that saw the broken screen in the broken build (1,450 found, 0 missed here), instead of a log search with 805 false alarms or waiting for complaints.
- **What changed:** each AI patch is gated by one Cypher statement, with the path that justifies it; the per-shake graph exports to one file you can keep as the case record.
- **Who approved it:** anything shared or off the path (payments, data layer, privacy settings, dosing) never ships on an agent's say-so. HOLD means a named person decides; in the original ShakeFix health app, dosing code always waited for a pharmacist.

Relate is what makes this practical for sensitive data: the graph runs inside the app's own process or the browser, so session data is not copied into a separate database service; each case is one file that can be kept as evidence or deleted on a retention schedule; and the same file reproduces the same verdicts with the Relate CLI. This shortens how long a bug hurts people unnoticed and documents the response. It is not a legal shield and not legal advice.

### How we built it
Static analysis of the shop's TypeScript (TypeScript compiler API) → code layer. Sessions simulated from the shop's own load-generator model → runtime layer. Everything loaded and queried with Relate's official WASM build, in Node and in the browser. Ground truth comes from running the real original and buggy code on every cart view, with no graph.

### Challenges
Making "who else was hurt" exact rather than "everyone who called the cart API": every screen's header calls that API, so log search over-counts. The graph knows which screens actually draw the broken function, and which build each session ran.

### What we learned
Real human fixes often reach beyond the path the user saw (data providers, multi-screen refactors). A strict gate needs a fast human HOLD path, not just BLOCK.

### What's next
Widening scope to the named component's own children, scanning Vue and Svelte, an npm release, running the silent-victim store natively in `.rl` files, and wiring the Action's verdicts into ShakeFix's call-back flow so silent victims are told automatically once a fix ships.

## Built with
relate, neo4j, cypher, webassembly, javascript, node.js, typescript, next.js, react, opentelemetry, mcp, github-actions, github-pages

## Relate features used
- `@relate/relate-wasm` 1.5.0: the same embedded engine in Node and in the browser, in-process, no server
- One throwaway graph per shake (fresh in-memory database; exported to one file; deleted on close)
- Native CLI + single-file `.rl` store: the same per-shake graph and gate Cypher run on Relate CLI 1.5.0 with 26/26 identical verdicts
- Cypher: quantified path patterns (`-[:RENDERS]->*`, `->+`), `ANY SHORTEST`, `COLLECT {}` / `COUNT {}` / `EXISTS {}` subqueries, `UNWIND` bulk loads, indexes
- Vector index + `SEARCH ... VECTOR INDEX ... SCORE AS` combined with graph traversal in one statement
- Agent access over MCP (our server wrapping Relate) + an agent skill file

## Third-party tools and data
- OpenTelemetry Demo "Astronomy Shop" (Apache-2.0): the app under test, cloned at run time, not redistributed; its git history for real past fixes
- vercel/commerce (MIT): second app for the backtest, cloned at run time, not redistributed
- TypeScript compiler API (Apache-2.0) for static analysis
- SQLite (Node's built-in `node:sqlite`) and sql.js (SQLite as WASM): only for the side-by-side comparison
- The Relate CLI release binary: only for the native `.rl` check
- HyperFrames (video rendering), Playwright (screenshots for the video): only for the demo video
- Node.js, git

## AI tools used
- Claude Code: coding assistant during development; it also wrote the 12 candidate patches the gate is tested on (disclosed in MISSES.md)
- ElevenLabs (voice "Ryan", eleven_v4): the demo video's voiceover
- No AI model runs inside the product: every verdict and every victim comes from Cypher; embeddings are local character trigrams

## Prior work disclosure
ShakeFix's base (shake SDK, GitLab agents, Second Opinion) was built before 11 Nov 2026 for GitLab's "Life After Code" hackathon. **None of that code is in this repository.** Everything here (code graph, generic scanner, per-shake scope gate, silent-victim search, precedent search, browser view, triage, CLI, GitHub Action, MCP server) is new work started on 8 Dec 2026. ShakeFix's measured shake-to-fix time (24 min 51 s) is quoted from that project, not re-run.

## Links
- Repo: https://github.com/spacenos-cto/shakefix-relate (topic: `relate`)
- Video: <YouTube link>
- Try in browser: https://spacenos-cto.github.io/shakefix-relate/web/ (story, 3-minute judge tour, live dashboard)
- Run it on your repo: https://spacenos-cto.github.io/shakefix-relate/web/use.html
- Use it on your repo: https://github.com/spacenos-cto/shakefix-relate/blob/main/docs/USE.md
