# Misses, weak spots and what we did not prove

Written so you don't have to find them.

## What failed or is weak

1. **The gate is strict on real human fixes.** On 10 real fixes from the shop's history it allowed 3, held 1 and **blocked 6**. Real people often fix a display bug by also changing the data provider (#3521), refactoring several screens at once (#2660, #3291) or adding API error handling (#3739). ShakeFix treats BLOCK as "send it back to the agent or a human widens the scope", but a team would see many BLOCKs at first. [Table](results/RESULTS.md#backtest-on-10-real-human-fixes-from-the-demos-git-history).
2. **The screen and component for each real fix were labelled by hand** from the commit subject. A different reading (e.g. #670 on the cart screen instead of home) changes that row.
3. **The real fixes are checked against today's code graph**, not the graph at the time of each commit. Files that were renamed since would show as "not on the path".
4. **The gate judges scope, not correctness.** P08 (wrong fix inside the cart total) and P09 (cosmetic change to the cart screen) are in scope, so the gate allows them. Only the regression test stops them (it fails on both). That is by design, but it means the gate alone is not enough.
5. **A plain folder rule did almost as well on our 12 patches**: it also let no harmful patch ship. What it lacks is the reason (it blocks P03 without naming the 3 screens) and it blocks the cart screen file itself (P09's file), which is on the path. We did not build a patch set that separates them more sharply.
6. **"1,450 of 1,450, 0 missed" is partly by construction.** The graph's only possible misses would be sessions that drew `CartItem` on a screen the code graph doesn't know about; in this app `CartItem` is drawn on one screen. Real telemetry would add misses we can't see here: sampled-out traces, sessions without an id, users on cached builds without build tags.
7. **The precedent embedding is crude**: hashed character trigrams, no semantic model, so it would miss a fix described in different words. It found #3521 because both texts say "price" and "cart". Ranks 2–5 are close in score.

## The product on a repo it was never tuned for (vercel/commerce)
- **Children of the named component are off the path.** Real fix a11b6ad ("long product card titles") changed `label.tsx`, a child of the card component we named, so the gate said BLOCK. A person would call that fix in scope. Naming the element or the child avoids it; the gate does not yet widen scope to the owner's own children.
- **No tests, so everything HOLDs.** Commerce has no tests, so 5 fixes that were on the path, on one screen, still HOLD on "no regression test". That is the rule working as designed, but on a repo like this it sends every fix to a person.
- **Labels are ours.** The screen and component for each commit were chosen by hand from the commit subject, before running the gate (fixtures/second-app/commerce-fixes.json). Someone else might label them differently.
- **Static imports only.** The scanner follows `import` statements and tsconfig aliases. `next/dynamic` by string, lazy registries and Vue/Svelte are not covered.
- **The first version broke on real apps.** It didn't read tsconfig `"@/*"` paths (a regex comment-stripper ate them), and it missed App Router layouts. Both were found on taxonomy/commerce and fixed; shop parity stayed 43/43.

## Graph vs grep: what the baseline does not prove
`npm run baseline` ([results/baseline.json](results/baseline.json)): one-hop grep missed 11 of 32 affected screens, the graph missed 0. Read these before quoting it.
1. **Grep tied the graph on 5 of 11 cases** (#3521, #2660, #2684, #3291, #670): same screens, no misses, no false alarms. When a fix edits a page file, a file a page imports directly, or `_app`/`_document`, plain text search is enough.
2. **Grep repeated until nothing new also misses nothing.** It found all 32 screens, but it took about 150 searches per case and flagged every screen every time (12 false alarms, all on the 4 single-screen cases). With an import-path-only search and some judgement, a careful person would do better than our mechanical version.
3. **The graph's 0 missed / 0 false alarms is partly by construction.** The truth (TypeScript's module resolver, per-page bundle closure) is code we wrote separately from the scanner, but it follows the same idea: imports. A bug that reaches a screen another way (an API response, a CSS class, a feature flag, a dynamic import by string) is outside both. Example: #3739 changes `pages/api/checkout.ts`; neither method links that API file to the checkout form that calls it.
4. **Only 4 screens.** 7 of the 11 fixes really reach all 4, so "flag every screen" would also find all 32 (with 12 false alarms). The graph's edge shows on the 4 single-screen cases (no false alarms) and against one-hop grep (no misses). A bigger app is a better test; we did not run this baseline on vercel/commerce.
5. **We did not tune the grep down.** Its exported-name search and the "a hit on `_app` means every screen" rule both help grep. Without the name search, grep finds 18 of 32 (14 missed).
6. **Same tree as the backtest:** every case is checked at shop tag 3.1.0, not at each fix's parent commit (all 11 fixes' files still exist there).

## What is simulated

1. **Sessions are simulated**, not recorded from real people. They follow the shop's own load generator (`locustfile.py`, parsed at run time), with two deviations:
   - the load generator's HTTP user uses a new user id for every add-to-cart, so its cart views are mostly empty; we keep one cart per session, as a real browser does;
   - screens follow the frontend code (add-to-cart goes to `/cart`, checkout to the order page, every screen's header calls `GET /api/cart`).
2. **Timeline is made up**: bug ships at hour 14, the shake happens after hour 40, the fix goes live 24 min 51 s later (ShakeFix's measured time on GitLab, quoted, not re-run here).
3. **The 12 candidate patches were written by a coding agent during the build**, including the deliberately bad ones. They are not from an independent agent run.
4. **The replay checks two files**: `CartItem.tsx` and `ProductPrice.tsx`. A patch that changes the number elsewhere (e.g. P05 in the data provider) is scored as "doesn't fix it" without running that code.
5. **The Cypress regression test in the patches is not executed** (that would need the full shop running in Docker). Its pass/fail is replayed from the real expressions instead.

## Relate is not the fastest engine here

1. **SQLite answers every question identically and is faster at most of them**: per bug report 32 vs 62 ms (both WASM), the silent-victim query 27 vs 301 ms, loading 0.3 vs 8.4 s. Relate wins only the gate itself (1.8 vs 7.5 ms). Neither side was tuned. [README](README.md#could-an-embedded-sql-database-do-it-yes-and-faster-we-measured-it), [compare-sqlite.json](results/compare-sqlite.json).
2. **Loading 4,000 sessions into Relate takes about 8 s** with our `UNWIND … MATCH` loader; we did not try a bulk import.

## The agent run

1. **One run per side, and no BLOCK happened**; the agents were started from the build session, not headless Claude Code with MCP (the CLI was not logged in). Details: [agent-run/AGENT_RUN.md](agent-run/AGENT_RUN.md).

## What we did not get to

1. **Native `.rl` is checked, not the main path.** `npm run native` loads the per-shake graph into a real `.rl` file with the official Relate CLI 1.5.0 and runs the gate statement there: 26/26 file verdicts match the WASM run ([results/native.json](results/native.json)). But the main pipeline and the silent-victim search run on WASM in memory; the 41,611-step store was not loaded into a `.rl` file.
2. **Relate's own MCP server** (`relate serve`) is not used; our MCP server wraps the WASM engine. Relate's own agent skill was installed and checked on the build machine (`relate skill install --agent claude-code`), but our agent flow does not depend on it.
3. **Session loading in the browser takes 15–40 s** (41,611 screen views, in a Web Worker so the page stays usable). Persisting the store with OPFS would make repeat visits instant.
4. **No real users have been notified**: `notices.csv` is a list of simulated sessions.
