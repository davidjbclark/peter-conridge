# The Meeting of the Waters

This public project builds a **sample edition** of Peter Conridge’s book with
Astro, TypeScript and CSS. The short passage about a paper boat was invented for
the preview. The build needs no credentials, book files or cloud access.
Keep originals and converted book material outside this checkout.

## Build and read the sample

Use Node.js 26.13.0 (pinned in `.nvmrc`) and npm 11.20.0. From the repository root,
install the locked dependencies and build a fresh copy.

```sh
npm ci
npm run typecheck
npm run build
npm test -- tests/sample.test.ts
npm run preview
```

Open the local URL printed by Astro. Stop the server with Ctrl+C.
The static HTML is in `build/preview/`, which Git ignores. Keep it local.
It is not a release of the book. For live editing, run `npm run dev`.

## Verify a change

After `npm ci`, run `npm run verify` for all implemented checks. This calls
`node scripts/check.mjs all`. The first check, `node tests/bootstrap.mjs`,
checks the lockfile, runs the type check, rebuilds the sample and verifies the
named Vitest result. It also deliberately selects a missing file and requires
Vitest to refuse that run. A skipped or empty selection cannot pass.

Vitest runs `tests/*.test.ts`. Playwright is configured for `tests/*.spec.ts`
in Chromium, Firefox and WebKit. Install the matching browsers once before
working on browser journeys.

```sh
npx playwright install chromium firefox webkit
```

The first milestone currently has a static smoke test. Browser journeys start
in T3. For a new [planned check](specs/river-exe/tasks.md), run
`node scripts/check.mjs <check-name>` after adding its declared tests.
Add the expected cases to cumulative verification when the check passes.

The previous introduction, seven website images and ordered reader links
remain in Git at `93a0303`. See the [edition design](specs/river-exe/design.md)
for the separate private conversion and release process.
