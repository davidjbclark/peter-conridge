# Task plan for The Meeting of the Waters

[Approved scope](README.md) · [Design](design.md) · [Task IDs, criteria and test files](spec.json) · [Review and approval record](record.json)

The first milestone is a book you can read from cover to end matter using invented material. This lets us exercise the entire reading path and protect the code repository before handling private pages. The same reader and browser checks will then run against the complete edition.

Work through T1–T17 in order. Each task includes its tests and implementation. The check beside each task uses public, synthetic inputs. The separate observations below each group are needed to accept the corresponding real-world outcomes. A blocked external step stays open and does not prevent independent local checks.

## 1 · Project and delivery

### T1 · Build a sample from a clean checkout — `sample-build`

Before replacing the template, verify that revision `93a0303` still supplies the 20 links, introduction and seven images. Start with a dependency-free Node assertion that the root lock entry contains no PDF viewer packages. It currently lists two. A failed legacy `canvas` install would tell us nothing about that assertion.

Remove the old template and PDF runtime from the new build. Pin Node 26 LTS and dependencies. Document and repeat a clean `npm ci`, type check, `npm run build` and Vitest smoke test without credentials or originals. Inspect fresh, visibly labelled static HTML in an ignored preview directory. Exercise a missing test selection and require verification to stop.

### T2 · Give every section an identity — `section-data`

Create one ordered list for the Introduction, 18 chapters, References and Illustrations. Generate links and metadata from it. Exercise the renderer with synthetic headings, long prose, verse, emphasis, quotes, numbered lists, repeated figures, masks and a photo-heavy Chapter 12 with a long caption. Check escaped text and reject missing, duplicate or reordered sections, invalid associations, executable markup and external or escaping asset paths.

### T3 · Read from any bookmark — `book-links`

Serve the generated files over HTTP. With JavaScript off in Chromium, Firefox and WebKit, follow Begin reading to Introduction and Contents to every direct section. Check URL, heading, distinctive text, labelled neighbours and history through 1 → 9 → 10, reload and back, then 18 → References → Illustrations → Contents and cover. Check the running title and last page.

Test both slash variants of `/the-meeting-of-the-waters` → Chapter 1, `/books` → Contents, `/about` → Introduction and `/blog` → cover. For an unknown path and chapters 0 and 19, require HTTP 404. Follow the Contents link on each error page to `/contents/` and verify the ordered list. Break one generated link and require verification to fail. Block external access and fail on attempted AWS or PDF requests.

### T4 · Read by touch and keyboard — `accessible-reading`

Check semantic headings, skip link, named navigation, visible focus, contrast, selectable type and 44 CSS pixel targets. Exercise desktop and phone layouts at 320 px, 390 × 844, both sides of breakpoints, enlarged type and 200% zoom. Rotate Chapter 12 to landscape and back without a reload. Keep the same URL, heading and section, wrap the long caption and reject clipping or page-wide horizontal scroll. Combine automated accessibility checks with keyboard and visual inspection. Distinguish emulation from any available device checks.

### T5 · Bound the first download — `transfer-budget`

Measure the cover and Chapter 12 separately at 390 × 844 and 1440 × 900 with fresh caches, first with scripts enabled and again with scripts disabled. Count every transferred response through load, font completion and bounded idle before scrolling, including lazy requests. Test one byte below, exactly at and one byte above both limits. Only the last fails for each of 1,000,000 total bytes and 50,000 compressed script bytes. Follow an ordinary link without scripting and reject whole-book preloading or other chapters’ photographs.

### T6 · Require all suites on the tested revision — `book-checks`

Run read-only Actions on every PR to the default branch and every push to it, including content tooling changes, without path filters. Separate type/build, content and browser jobs. The always-running **Book checks** job compares machine-readable results with an independent list of required jobs, suites, cases and browser projects for this run and revision. Omit Firefox while the others pass. Also try skips, cancellation, failure, stale results and missing mobile, accessibility or budget cases. Each must block. Check that public jobs need no private access and expose no private logs, caches, captures or build artifacts.

### T7 · Preserve the repository through the rename — `protected-main`

Test the outgoing Git history in a disposable repository. Add a synthetic PDF, delete it in the next commit and verify the push is refused even though the current file list passes. Repeat with private conversion output. Test the deployment preflight and protection checks against synthetic states. An unknown push target, missing PR, changed history, optional check or admin bypass must stop progress. Check the operator instructions against the live observations below.

### T8 · Verify automatic merge — `auto-merge`

Use PR and check histories to reject unrelated or draft PRs, pending or failing results, and a green result belonging to the previous head. Verify the final head, tested revision and resulting merge on `main`. A merge must leave the public edition untouched.

**GitHub evidence for T7–T8.** Keep small human-attributed commits. Use only the owner's authenticated `gh` identity for PR writes. No remote mutation is part of planning.

1. Before **every public push, including the first**, inspect the current tree and all outgoing commits for originals and private material. Check names and contents, including deleted or renamed files. If anything is suspect or history is incomplete, do not push. Keep the remote unchanged. Apply this from the start, by manual inspection until the T7 check exists.
2. Before the first public push, rename or merge, inspect deployment triggers for all branches, both branch names and the default branch. The recorded HTTP 400 from the AWS push hook does not rule out a deployment. Obtain the owner's confirmation if the external setup cannot be inspected. Hold the operation while publishing risk remains.
3. With authorisation, snapshot access, history and open PRs, rename `master` to `main` through GitHub, refresh tracking and verify the default, history and PRs including the five baseline Dependabot PRs. Leave their enrolment alone.
4. Establish **Book checks** on the overhaul draft. Require that Actions status on up-to-date PRs before readiness. Enforce for admins with no direct pushes, bypass, force pushes or deletion and no extra approval count. Read back protection. A missing control keeps the PR unmerged.
5. Observe a blocked revision and fresh checks after correction. Enrol only the intended ready PR for auto-merge, verify the merged commit and recheck the live edition. Repeat the checks on subsequent overhaul PRs.

## 2 · Complete edition

### T9 · Prove the sources can be recovered — `source-custody`

Extend T7’s history check to the separate private repository, where converted material belongs but originals remain forbidden. Use disposable repositories and synthetic archives. Detect a public repository in place of the private one, a mismatched digest, a missing image and an incomplete restore. Check the relevant tree, history, visibility and access before each push.

### T10 · Account for the words on every page — `text-fidelity`

Drive the pinned private Python conversion tools from synthetic tests. Compare two extractions and rendered pages. Capture block order, coordinates, styles and page breaks. Flag blank, low-text and conflicting pages. Check a split sentence, verse, quotes, emphasis, a missing line and swapped paragraphs. Require individual review of joins, hyphenation and running numbers. Preserve spelling, punctuation, references and credits.

### T11 · Account for each picture in context — `image-placements`

Extract orientation and transparency with each placement. Test repeats, reordered pictures, a soft mask, an upright EXIF-8 ladder and a sentence interrupted by a figure. Preserve captions where present, credits and reviewed alternatives. Keep subjects intact and remove unnecessary location metadata. Count the frontispiece among the seven website pictures and reconcile overlap without deleting intentional repeats.

**Private evidence for T9–T11.** Keep originals and an independently restorable archive outside GitHub. Restore and verify all 20 PDF identities. Check the proposed private repository name, access and private visibility before use. Work in a separate checkout outside the public tree. Keep converted data, image masters, reviewed exceptions and the independent source mapping there. Back up its full history separately and restore the approved commit, reconciliation record, file digests and image inventory into a clean location after conversion.

Review all 500 pages and the homepage introduction. Reconcile 138 references, 299 illustration entries, 305 chapter placements including 295 soft masks and the seven site images. Resolve discrepancies in Chapters 8, 11, 12 and 13 against the pages. Check the panorama and the house → prose → weir on Chapter 12 PDF page 34, printed page 316. Unresolved differences block release even when totals match.

## 3 · Reading experience

### T12 · Match the approved book design — `book-layout`

Compare the spread and phone cover against the approved studies. Check the title, author, full river frontispiece, decorative engraving, ribbon and small chevron after Begin reading. Inspect the warm paper, worn edges, green cloth, local fonts, fallbacks and OFL notices. Confirm Chapter 1 opens with its panorama above the heading. Check comfortable continuous prose, drop capital where it fits, line length and spacing. Repeat T3–T5 after styling.

### T13 · Fit photographs to the page — `responsive-photos`

Check responsive WebP and fallback selection, dimensions, natural aspect ratio, no upscaling or cropping and lazy loading below the opening view. Delay and fail an image. Keep its space, alternative text, caption, nearby prose and links usable. Inspect wide and narrow views, including the mask edges, tall photograph and long caption.

### T14 · Show the reading terms — `reading-rights`

Verify the title page and every section permit free personal reading on the site, reserve other rights including commercial reuse and redistribution to the respective holders, and retain legal exceptions and credits. Separate software terms in the repository. Use invented private details to test for disclosure in text, metadata, alt text and output files. Apply no blanket licence.

**Visual evidence for T12–T14.** Review cover, chapter and photo-heavy layouts on the sample and repeat with the actual pictures and text in private. Inspect each placement against its source. Keep manuscript screenshots and design studies out of public history and CI.

## 4 · Release verification

### T15 · Isolate the real build — `trusted-build`

Run `npm run build:book` only with an explicit clean private checkout, reviewed code and content revisions, approved inventory and matching edition identity. Validate data before rendering into fresh, isolated staging. Reject missing or dirty inputs, sample substitution, unsafe paths including links outside the root and executable content. Interrupt and retry builds. No partial or previous output can become the new release.

### T16 · Prove the staged edition — `edition-proof`

Compare rendered ordered text, structure and figure identities with the independently reviewed T10–T11 baseline. Mutate a line and swap two pictures while keeping counts equal. Require fresh T3–T5 and T12–T14 results on the same real output. Allow only expected HTML, optimised images, CSS, fonts and routing files. Reject private details, originals, sample material, metadata leaks, secrets and stale or missing evidence. Only passing output can acquire a release directory and a private record of both revisions and its digest.

### T17 · Check release permission and recovery — `release-control`

Rehearse with disposable files and a test host. Missing permissions or owner release approval must still allow private verification and block publication. Bind approval to the reviewed revisions and output digest. Reject altered files after verification and a different verified edition presented with the earlier approval. Test a failed switch, recovery of the prior edition and a repeat of the same verified files.

**Release evidence for T15–T17.** Repeat the actual edition checks privately. With permission, verify restricted HTTPS staging, redirects, status codes, content types, access controls, image requests and the reading journey. Keep the prior edition available. Only an expressly authorised switch may expose the verified files. Recheck public reading without credentials and restore the previous edition on failure. No paid service, DNS change, new host, licence change or AWS retirement is implied. Leave the existing PDF links accessible.

## How each task runs

- Alex checks the case brief and owns the runner. Before starting T1, add the registered cumulative `sample-verification` to `required` alongside `private-sources`. Freeze the registry for the whole run so earlier tasks can be reopened. The planned test files and commands arrive with implementation.
- Write both T1 test files before red. The Node bootstrap checks the lock before loading installed tools. T1 green adds locked Vitest and Playwright setup, browser installation instructions and `scripts/check.mjs`. From T2 onward, the command can select each named check’s declared test paths before red, even before that suite joins `all`. Extend the independent cumulative list of expected cases on each green. Never infer success from discovered files alone. Build fresh, use bounded waits and keep generated files ignored.
- Ben first writes only the declared tests. Require a named, observed assertion against the existing behaviour. For new safeguards, pass a bad input to the existing check or inspect actual output, such as a deleted PDF missed in history or two swapped figures accepted by a count check. A missing command or import blocks the run. Replan if no genuine failing example exists. Emit `PASS <check>` for complete success, `ASSERT <check>` for an observed assertion with nonzero exit, and `BLOCKED <check>` for missing setup, empty selection, skips or errors. Preserve test inputs through green. Pause for human review of red unless a finite batch is authorised.
- Tess and Iris independently review each task. Keep raw private evidence out of the runner and use sanitised observations. At convergence Maya traces all ten criteria and a fresh reviewer checks the integrated result, including live and private evidence. Leave unobserved outcomes open. Complete the retrospective before closing.
