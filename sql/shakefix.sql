-- The same questions as cypher/shakefix.cypher, answered by SQLite (node:sqlite, in-memory) for a fair
-- side-by-side. Graph walks are recursive CTEs over an edges(src, dst, type) table.
-- Used by src/compare-sqlite.mjs. Parameters are :name.

-- name: schema
CREATE TABLE files (path TEXT PRIMARY KEY, kind TEXT);
CREATE TABLE symbols (id TEXT PRIMARY KEY, name TEXT, file TEXT, start INT, "end" INT);
CREATE TABLE screens (route TEXT PRIMARY KEY, name TEXT, entry TEXT);
CREATE TABLE edges (src TEXT, dst TEXT, type TEXT);
CREATE TABLE emits (file TEXT, cy TEXT);
CREATE TABLE checks (test TEXT, cy TEXT);
CREATE TABLE visits (test TEXT, route TEXT);
CREATE INDEX edges_src ON edges (type, src);
CREATE INDEX edges_dst ON edges (type, dst);
CREATE INDEX symbols_file ON symbols (file);
CREATE TABLE shake_scope (file TEXT PRIMARY KEY, kind TEXT, also_on TEXT, n INT);
CREATE TABLE shake_guards (test TEXT PRIMARY KEY);

-- name: runtime_schema
CREATE TABLE builds (id TEXT PRIMARY KEY, deployedAt REAL);
CREATE TABLE changed (build TEXT, symbol TEXT, change TEXT);
CREATE TABLE sessions (id TEXT PRIMARY KEY, user TEXT, build TEXT);
CREATE TABLE steps (session TEXT, i INT, route TEXT, t INT, PRIMARY KEY (session, i));
CREATE TABLE showed (session TEXT, step INT, product TEXT, quantity INT);
CREATE TABLE products (id TEXT PRIMARY KEY, units INT, nanos INT);
CREATE INDEX steps_route ON steps (route);
CREATE INDEX showed_step ON showed (session, step);

-- name: owner_file
SELECT s.file AS file, s.id AS symbol FROM symbols s JOIN files f ON f.path = s.file
WHERE s.name = :owner AND f.kind IN ('component', 'screen');

-- name: scope
WITH RECURSIVE
  down(f) AS (SELECT entry FROM screens WHERE route = :route
              UNION SELECT e.dst FROM edges e JOIN down d ON e.src = d.f WHERE e.type = 'RENDERS'),
  up(f) AS (SELECT :ownerFile
            UNION SELECT e.src FROM edges e JOIN up u ON e.dst = u.f WHERE e.type = 'RENDERS'),
  chain(f) AS (SELECT f FROM down INTERSECT SELECT f FROM up),
  el(f) AS (SELECT e.dst FROM edges e JOIN emits m ON m.file = e.dst
            WHERE e.type = 'RENDERS' AND e.src = :ownerFile AND m.cy = :element),
  core(f) AS (SELECT f FROM chain UNION SELECT f FROM el),
  styles(f) AS (SELECT e.dst FROM edges e JOIN core c ON e.src = c.f JOIN files x ON x.path = e.dst
                WHERE e.type = 'USES' AND x.kind = 'style'),
  scope(f) AS (SELECT f FROM core UNION SELECT f FROM styles)
SELECT s.f AS file, x.kind AS kind FROM scope s JOIN files x ON x.path = s.f ORDER BY s.f;

-- name: also_on
WITH RECURSIVE
  start(f) AS (SELECT :file WHERE :style = 0
               UNION SELECT e.src FROM edges e WHERE :style = 1 AND e.type = 'USES' AND e.dst = :file),
  up(f) AS (SELECT f FROM start
            UNION SELECT e.src FROM edges e JOIN up u ON e.dst = u.f WHERE e.type = 'RENDERS')
SELECT DISTINCT s.route AS route FROM screens s JOIN up ON s.entry = up.f WHERE s.route <> :route ORDER BY s.route;

-- name: guard_tests
SELECT test FROM visits WHERE route = :route
UNION
SELECT c.test FROM checks c JOIN emits m ON m.cy = c.cy WHERE m.file IN (SELECT value FROM json_each(:scopeFiles))
ORDER BY 1;

-- name: gate
SELECT t.file AS file,
       COALESCE(s.name, CASE WHEN t.newFile THEN '(new file)' ELSE '(file level)' END) AS fn,
       CASE
         WHEN g.test IS NOT NULL THEN 'BLOCK'
         WHEN t.newFile AND instr(t.file, '/cypress/e2e/') > 0 THEN 'ALLOW'
         WHEN sc.file IS NULL THEN 'BLOCK'
         WHEN sc.n > 0 THEN 'HOLD'
         ELSE 'ALLOW'
       END AS verdict
FROM (SELECT key AS k, json_extract(value, '$.file') AS file, json_extract(value, '$.symbol') AS symbol,
             json_extract(value, '$.newFile') AS newFile FROM json_each(:touches)) t
LEFT JOIN shake_scope sc ON sc.file = t.file
LEFT JOIN shake_guards g ON g.test = t.file
LEFT JOIN symbols s ON s.id = t.symbol
ORDER BY t.k;

-- name: explain_block
-- Shortest path, the long way: breadth-first distances, then walk back from the target one level at a time.
WITH RECURSIVE
  g(src, dst) AS (SELECT src, dst FROM edges WHERE type IN ('RENDERS', 'USES', 'CALLS_API', 'HANDLED_BY', 'CALLS_RPC', 'OWNS')),
  bfs(f, depth) AS (SELECT entry, 0 FROM screens WHERE route = :route
                    UNION SELECT g.dst, b.depth + 1 FROM g JOIN bfs b ON g.src = b.f WHERE b.depth < 10),
  dist(f, d) AS (SELECT f, MIN(depth) FROM bfs GROUP BY f),
  back(f, d, path) AS (SELECT f, d, f FROM dist WHERE f = :file
                       UNION ALL
                       SELECT g.src, b.d - 1, g.src || ' > ' || b.path FROM g JOIN back b ON g.dst = b.f
                       JOIN dist x ON x.f = g.src AND x.d = b.d - 1 WHERE b.d > 0)
SELECT path FROM back WHERE d = 0 LIMIT 1;

-- name: silent_victims
WITH RECURSIVE
  intro AS (SELECT b.deployedAt AS d FROM changed c JOIN builds b ON b.id = c.build WHERE c.symbol = :symbol AND c.change = 'introduced'),
  fix AS (SELECT b.deployedAt AS d FROM changed c JOIN builds b ON b.id = c.build WHERE c.symbol = :symbol AND c.change = 'fixed'),
  hit AS (SELECT id FROM builds WHERE deployedAt >= (SELECT d FROM intro)
          AND ((SELECT d FROM fix) IS NULL OR deployedAt < (SELECT d FROM fix))),
  up(f) AS (SELECT file FROM symbols WHERE id = :symbol
            UNION SELECT e.src FROM edges e JOIN up u ON e.dst = u.f WHERE e.type = 'RENDERS'),
  scr AS (SELECT s.route FROM screens s JOIN up ON s.entry = up.f)
SELECT s.id AS session, s.user AS user, s.build AS build, st.route AS screen, MIN(st.t) AS firstSeen
FROM sessions s JOIN steps st ON st.session = s.id
WHERE s.build IN (SELECT id FROM hit) AND st.route IN (SELECT route FROM scr) AND s.id <> :shaker
  AND EXISTS (SELECT 1 FROM showed w WHERE w.session = st.session AND w.step = st.i)
GROUP BY s.id ORDER BY firstSeen;
