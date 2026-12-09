# Demo shop for the GitHub Action

This folder is the Next.js frontend of the [OpenTelemetry Astronomy Shop](https://github.com/open-telemetry/opentelemetry-demo) (`src/frontend`, tag 3.1.0, commit `dedc017`), Apache-2.0, copyright The OpenTelemetry Authors ([LICENSE](LICENSE)). It is here only so the ShakeFix GitHub Action has a real app to gate on real pull requests ([.github/workflows/shakefix-demo.yml](../../.github/workflows/shakefix-demo.yml)).

Changes from upstream:

1. **The bug from Case #1 is injected:** `Math.floor` → `Math.ceil` in [`components/CartItems/CartItem.tsx`](components/CartItems/CartItem.tsx) (see [fixtures/bug.diff](../../fixtures/bug.diff)).
2. **Removed:** `public/` (images), `package-lock.json` and the Dockerfiles. The app is not meant to be built from here; ShakeFix only reads its source.

The main pipeline (`npm run proof`) does not use this copy; it clones the shop at run time.
