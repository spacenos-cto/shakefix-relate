// ShakeFix + Relate: every decision below is one Cypher statement run by Relate.
// The agent proposes; these queries decide; a human approves anything marked HOLD.
// Parameters are passed as $name. Run them yourself with the Relate CLI or the browser view.

// name: owner_file
// Which source file defines the component the user pointed at (from the shake's component stack)?
MATCH (sym:Symbol {name: $owner})-[:IN]->(f:File)
WHERE f.kind IN ['component', 'screen']
RETURN f.path AS file, sym.id AS symbol;

// name: scope
// LAYER 1 — the scope gate's allow-list for one shake.
// Every file on a render path from the screen the user saw to the component they pointed at,
// plus the file that draws the element itself, plus style files those files use.
// For each file: which OTHER screens also draw it (that decides ALLOW vs HOLD).
// The path may start at the screen's own file or at a layout / app shell that wraps it (Next.js app router, _app).
MATCH (sc:Screen {route: $route})-[:ENTRY]->(entry:File)
MATCH (owner:File {path: $ownerFile})
MATCH (start:File) WHERE start = entry OR EXISTS { (start)-[:WRAPS]->(entry) }
MATCH p = (start)-[:RENDERS]->*(owner)
UNWIND nodes(p) AS f
WITH DISTINCT sc, f
WITH sc, collect(f) AS chain
OPTIONAL MATCH (:File {path: $ownerFile})-[:RENDERS]->(ef:File)-[:EMITS]->(:Element {cy: $element})
WITH sc, chain + CASE WHEN ef IS NULL THEN [] ELSE [ef] END AS files
UNWIND files AS f
OPTIONAL MATCH (f)-[:USES]->(st:File {kind: 'style'})
WITH sc, files, collect(DISTINCT st) AS styles
UNWIND files + styles AS f
WITH DISTINCT sc, f
RETURN f.path AS file, f.kind AS kind,
       CASE WHEN f.kind = 'style'
         THEN COLLECT { MATCH (f)<-[:USES]-(:File)<-[:RENDERS]-*(:File)-[:WRAPS]->{0,1}(:File)<-[:ENTRY]-(o:Screen) WHERE o <> sc RETURN DISTINCT o.route }
         ELSE COLLECT { MATCH (f)<-[:RENDERS]-*(:File)-[:WRAPS]->{0,1}(:File)<-[:ENTRY]-(o:Screen) WHERE o <> sc RETURN DISTINCT o.route }
       END AS alsoOn
ORDER BY file;

// name: guard_tests
// Existing tests that visit the shaken screen or check an element drawn by an in-scope file:
// a fix may not edit them, and they must stay green.
MATCH (t:Test)
WHERE EXISTS { (t)-[:VISITS]->(:Screen {route: $route}) }
   OR EXISTS { (t)-[:CHECKS]->(:Element)<-[:EMITS]-(f:File) WHERE f.path IN $scopeFiles }
RETURN t.file AS test, COLLECT { MATCH (t)-[:VISITS]->(s:Screen) RETURN s.route } AS visits
ORDER BY test;

// name: make_shake_graph
// The throwaway per-shake graph: what the user saw -> component -> files -> functions -> tests.
MATCH (sc:Screen {route: $route}), (el:Element {cy: $element})
CREATE (sh:Shake {id: $shakeId, session: $session, build: $build, said: $said, at: $at})
CREATE (sh)-[:SAW]->(sc), (sh)-[:POINTED_AT]->(el)
WITH sh
UNWIND $scope AS x
MATCH (f:File {path: x.file})
CREATE (sh)-[:IN_SCOPE {alsoOn: x.alsoOn}]->(f)
WITH DISTINCT sh
UNWIND $guards AS g
MATCH (t:Test {file: g})
CREATE (sh)-[:GUARDED_BY]->(t)
RETURN count(*) AS guards;

// name: gate
// LAYER 1 — the gate. One row per file/function an agent's patch touches.
// ALLOW: on the render path and drawn only on this screen.  HOLD: on the path but also drawn on
// other screens (a human approves, with those screens listed).  BLOCK: off the path, or an edit
// to an existing guard test.  New test files are allowed (that is the regression test).
UNWIND $touches AS t
MATCH (sh:Shake {id: $shakeId})
OPTIONAL MATCH (sh)-[r:IN_SCOPE]->(:File {path: t.file})
OPTIONAL MATCH (sh)-[:GUARDED_BY]->(g:Test {file: t.file})
OPTIONAL MATCH (sym:Symbol {id: t.symbol})
WITH t, r, g, sym,
     CASE
       WHEN g IS NOT NULL THEN 'BLOCK'
       WHEN t.newFile AND (t.file CONTAINS '/cypress/e2e/' OR coalesce(t.isTest, false)) THEN 'ALLOW'
       WHEN r IS NULL THEN 'BLOCK'
       WHEN size(r.alsoOn) > 0 THEN 'HOLD'
       ELSE 'ALLOW'
     END AS verdict
RETURN t.file AS file, coalesce(sym.name, CASE WHEN t.newFile THEN '(new file)' ELSE '(file level)' END) AS fn,
       verdict,
       CASE
         WHEN g IS NOT NULL THEN 'edits an existing test that guards this screen'
         WHEN verdict = 'ALLOW' AND t.newFile THEN 'new regression test'
         WHEN r IS NULL THEN 'not on the path from the screen the user saw'
         WHEN verdict = 'HOLD' THEN 'on the path, but also drawn on ' + reduce(s = '', x IN r.alsoOn | s + CASE WHEN s = '' THEN '' ELSE ', ' END + x)
         ELSE 'on the path, drawn only on this screen'
       END AS why;

// name: explain_block
// For a blocked file: how (if at all) it connects to the screen the user saw.
MATCH (sc:Screen {route: $route})-[:ENTRY]->(entry:File), (f:File {path: $file})
OPTIONAL MATCH p = ANY SHORTEST (entry)-[:RENDERS|USES|CALLS_API|HANDLED_BY|CALLS_RPC|OWNS]->+(f)
RETURN CASE WHEN p IS NULL THEN [] ELSE [n IN nodes(p) | coalesce(n.path, n.name, n.route)] END AS via,
       CASE WHEN p IS NULL THEN [] ELSE [x IN relationships(p) | type(x)] END AS hops;

// name: silent_victims
// LAYER 2 — every other session that rendered the faulty function in a build that carried it.
// Code layer (Symbol -> File -> screens that render it) joined to runtime layer (Build -> Session -> Step)
// in ONE statement. A cart screen with no lines never draws CartItem, so it is excluded.
MATCH (bad:Symbol {id: $symbol})<-[:CHANGED {change: 'introduced'}]-(intro:Build)
OPTIONAL MATCH (bad)<-[:CHANGED {change: 'fixed'}]-(fix:Build)
MATCH (b:Build) WHERE b.deployedAt >= intro.deployedAt AND (fix IS NULL OR b.deployedAt < fix.deployedAt)
MATCH (bad)-[:IN]->(:File)<-[:RENDERS]-*(:File)<-[:ENTRY]-(sc:Screen)
MATCH (b)<-[:RAN]-(s:Session)-[:STEP]->(st:Step)-[:ON]->(sc)
WHERE s.id <> $shaker AND EXISTS { (st)-[:SHOWED]->(:Product) }
WITH s, b, sc, min(st.t) AS firstSeen
RETURN s.id AS session, s.user AS user, b.id AS build, sc.route AS screen, firstSeen
ORDER BY firstSeen;

// name: victim_lines
// What each candidate actually saw (for replaying the fix's regression check).
MATCH (s:Session)-[:STEP]->(st:Step)-[:ON]->(:Screen {route: $route})
WHERE s.id IN $sessions
MATCH (st)-[r:SHOWED]->(p:Product)
RETURN s.id AS session, st.i AS step, p.id AS product, p.units AS units, p.nanos AS nanos, r.quantity AS quantity;

// name: baseline_log_search
// BASELINE (no graph): what an APM log search would do — every session that called the cart API
// while the bad build was live.
MATCH (s:Session)-[:STEP]->(st:Step)
WHERE s.id <> $shaker AND st.t >= $fromT AND st.t < $toT AND 'GET /api/cart' IN st.apis
RETURN DISTINCT s.id AS session;

// name: baseline_same_as_reporter
// BASELINE (no graph): "find users who did what the reporter did" — same screen, same product
// in the cart, inside the same time window.
MATCH (s:Session)-[:STEP]->(st:Step)-[:ON]->(:Screen {route: $route})
MATCH (st)-[:SHOWED]->(:Product {id: $product})
WHERE s.id <> $shaker AND st.t >= $fromT AND st.t < $toT
RETURN DISTINCT s.id AS session;

// name: precedent
// LAYER 3 — fix precedent: vector search over past real fixes, then traverse to the files they
// touched and mark which are on this shake's path. Vector + traversal in one statement.
MATCH (pr:Precedent)
SEARCH pr IN (VECTOR INDEX precedent_vec FOR $vec LIMIT 5)
SCORE AS score
OPTIONAL MATCH (pr)-[:TOUCHED]->(f:File)
OPTIONAL MATCH (sh:Shake {id: $shakeId})-[:IN_SCOPE]->(f)
RETURN pr.sha AS sha, pr.subject AS subject, round(score * 1000) / 1000.0 AS score,
       collect(DISTINCT f.path) AS touched, collect(DISTINCT CASE WHEN sh IS NULL THEN null ELSE f.path END) AS onThisPath
ORDER BY score DESC;

// name: exposure
// Triage: how many sessions drew a component at all (any screen that renders it, any build).
// An exposure count, not a victim count: it says how far a bug in this file could reach.
MATCH (f:File {path: $file})<-[:RENDERS]-*(:File)<-[:ENTRY]-(sc:Screen)<-[:ON]-(:Step)<-[:STEP]-(s:Session)
RETURN count(DISTINCT s) AS sessions, collect(DISTINCT sc.route) AS screens;

// name: blast_radius
// For any changed file (no shake needed): which screens draw or use it, directly or through the app shell,
// and which existing tests cover those screens. Powers `shakefix check` and the GitHub Action's PR report.
UNWIND $files AS path
OPTIONAL MATCH (f:File {path: path})
RETURN path AS file, f.kind AS kind,
       COLLECT { MATCH (f)<-[:RENDERS|USES]-*(:File)-[:WRAPS]->{0,1}(:File)<-[:ENTRY]-(s:Screen) RETURN DISTINCT s.route } AS screens,
       COLLECT { MATCH (f)<-[:RENDERS|USES]-*(:File)-[:WRAPS]->{0,1}(:File)<-[:ENTRY]-(:Screen)<-[:VISITS]-(t:Test) RETURN DISTINCT t.file } AS tests;
