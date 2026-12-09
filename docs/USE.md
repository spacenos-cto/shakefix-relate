# Use ShakeFix on your own repo in 2 minutes

ShakeFix is a scope gate for AI-written fixes. It reads your Next.js or React TypeScript app into a throwaway [Relate](https://github.com/relatedb/relate) graph (screens → components → files → functions → tests), asks it one Cypher question, and throws it away. No server, no account, no AI model, no API key. Nothing leaves your machine.

Needs Node 20+ and git. Works with the Next.js `pages/` router and the `app/` router, with tsconfig path aliases (`@/…`) and `baseUrl` imports, in a monorepo or not (it finds the app folder).

## 1. See what the graph sees (10 seconds)

Run it from your repo's root folder:

```powershell
npx github:spacenos-cto/shakefix-relate scan
```

You get your screens, which tests visit each one, and the **shared components**: the files where one fix reaches more than one screen. A fix there always waits for a person.

## 2. Before a fix: what may it touch?

Say where the bug shows (a route) and what draws it (a component name or file):

```powershell
npx github:spacenos-cto/shakefix-relate scope --screen /cart --component CartItem
```

- **ALLOW**: on the render path, drawn only on this screen.
- **HOLD**: on the path but also drawn on other screens (it names them). A person approves.
- Everything else: **BLOCK**. Existing tests that guard this screen may not be edited.

Add `--element <data-testid>` if you know the exact element. It pulls the file that draws that element into scope.

## 3. After a fix: gate it

```powershell
npx github:spacenos-cto/shakefix-relate gate --screen /cart --component CartItem --base origin/main
```

It checks your branch plus any uncommitted and untracked files against `origin/main`. It gives a verdict per file and function, with the reason; a blocked file also shows its nearest link to the screen. Exit code: 0 ALLOW, 1 BLOCK, 2 HOLD. A fix with no new test file is HOLD: no reproduction, no fix.

Want the blast radius of any branch, with no bug report?

```powershell
npx github:spacenos-cto/shakefix-relate check --base origin/main
```

## 4. In CI: the GitHub Action

`.github/workflows/shakefix.yml`:

```yaml
name: ShakeFix
on:
  pull_request:
    types: [opened, synchronize, edited, labeled, unlabeled]
permissions:
  contents: read
  pull-requests: write
jobs:
  gate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 }
      - uses: spacenos-cto/shakefix-relate@main
```

- **Every PR** gets one comment, updated in place, showing which screens the change reaches and which tests cover them.
- **A PR that names its bug** gets a verdict. Add this line to the PR description: `ShakeFix: /cart CartItem`. BLOCK fails the check. HOLD fails until a person adds the `shakefix-approved` label. ALLOW passes.
- **Inputs**: `base`, `shake` (instead of the PR line), `approved-label`, `comment`, `github-token`.

## 5. Inside your coding agent: MCP

Claude Code:

```powershell
claude mcp add shakefix -- npx github:spacenos-cto/shakefix-relate mcp
```

Or in any MCP client's config:

```json
{ "mcpServers": { "shakefix": { "command": "npx", "args": ["github:spacenos-cto/shakefix-relate", "mcp"] } } }
```

The tools are `list_screens`, `shake_scope {screen, component}`, `check_patch {diff}`, `blast_radius {files}`, `cypher_read` (read-only) and `close_shake`. Tell the agent: "call shake_scope first, stay inside it, and call check_patch before you propose". [skills/shakefix-relate/SKILL.md](../skills/shakefix-relate/SKILL.md) says this in full.

## 6. Your rules: `shakefix.json`

This file is optional. Put it at the repo root or in the app folder:

```json
{
  "protected": ["src/**/dosing/**", "src/**/payments/**", "src/lib/auth/**"],
  "ignore": ["storybook", "generated"]
}
```

`protected` paths are always at least HOLD, whatever the graph says. Use it for code where a wrong change hurts people: doses, money, privacy, auth.

## What it does not do (yet)

- **React and Next.js TypeScript/JavaScript only.** Vue, Svelte and backend-only repos are not scanned.
- **Static imports only.** `dynamic()`/lazy imports by string and runtime-registered components are not followed.
- **A fix inside a child of the component you named is BLOCK**, unless you name that child or its element. On vercel/commerce, 1 of 10 real fixes hit this ([results/second-app.json](../results/second-app.json)).
- **Repos with no tests HOLD every fix** ("no regression test"). That is deliberate, but noisy until you add tests.
- **The silent-victim search needs your session data** (screens and builds per session). The scanner covers the code side only; see [src/sessions.mjs](../src/sessions.mjs) for the shape.
