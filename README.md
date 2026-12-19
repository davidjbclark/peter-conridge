# The Meeting of the Waters

This public project builds a **sample edition** of Peter Conridge’s book with
Astro, TypeScript and CSS. The introduction, 18 chapters, references and
illustrations tell an invented story about a paper boat. The build needs
no credentials, book files or cloud access.
Keep originals and converted book material outside this checkout.

## Build and read the sample

Use Node.js 26.13.0 (pinned in `.nvmrc`) and npm 11.20.0. From the repository root,
install the locked dependencies and build a fresh copy.

```sh
npm ci
npm run typecheck
npm run build
npm test
npm run preview
```

Open the local URL printed by the preview server. Stop it with Ctrl+C.
The static HTML is in `build/preview/`, which Git ignores. Keep it local.
For live editing, run `npm run dev`. To check bookmarks, use `npm run preview`
after building. The preview serves the built files, applies the exact 301
rules in the generated `_redirects` and serves `404.html` with HTTP 404 for
unknown paths. Check the actual host separately before releasing.

## Verify a change

Vitest runs `tests/*.test.ts`. Playwright runs `tests/*.spec.ts` against the
local preview in Chromium, Firefox and WebKit. After `npm ci`, install the
matching browsers before the first full verification.

```sh
npx playwright install chromium firefox webkit
npm run verify
```

The verification command runs
`node scripts/check.mjs all`. The first check, `node tests/bootstrap.mjs`,
checks the lockfile, runs the type check, rebuilds the sample and verifies the
named Vitest result. It also deliberately selects a missing file and requires
Vitest to refuse that run. A skipped or empty selection cannot pass.

Each build checks links against its output. Run `node scripts/check.mjs book-links`
for the browser journeys with JavaScript disabled, bookmark redirects, recovery
from missing pages and a deliberately broken link in a disposable copy.

Run `node scripts/check.mjs section-data` for a fresh build and focused checks
of the ordered contents, rendered sections and validation failures.
`src/sample.json` holds the invented material. `src/book.ts` validates it before
Astro creates any pages. Keep illustration files in `public/sample/` and use
distinct block IDs for each placement, including repeated pictures.

For a new [planned check](specs/river-exe/tasks.md), run
`node scripts/check.mjs <check-name>` after adding its declared tests.
Add the expected cases to cumulative verification when the check passes.

The previous introduction, seven website images and ordered reader links
remain in Git at `93a0303`. See the [edition design](specs/river-exe/design.md)
for the separate private conversion and release process.
