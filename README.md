# The Meeting of the Waters

This public project builds a **sample edition** of Peter Conridge’s book with
Astro, TypeScript and CSS. The introduction, 18 chapters, references and
illustrations tell an invented story about a paper boat. The build needs
no credentials, book files or cloud access.
Keep originals and converted book material outside this checkout.

## Reading and software terms

The proposed web edition is free to read here for personal use. The
respective rights holders reserve all other rights, including commercial
use and redistribution, except where permitted by law. Keep the original
credits with the work. Check permissions for the text, photographs and
third-party material before publishing. Private verification can continue
while permissions and the owner's release decision are outstanding.

This reading notice covers the book. It grants no software licence for
the site’s code. Dependencies and fonts retain their own terms.

Run `node scripts/check.mjs reading-rights` to test the sample notice,
credits and disclosure checks with invented details. For the real edition,
keep the list of private details outside both repositories and CI. The
check can spot listed details in output paths, file contents, HTML text
and attributes. Review the rendered edition for other disclosures as well.

## Build and read the sample

Use Node.js 26.13.0 (pinned in `.nvmrc`) and npm 11.20.0. From the repository root,
install the locked dependencies and build a fresh copy. The sample build
requires only Node and npm. For the test suite, activate a Python 3.12
environment with `python` on PATH, run
`python -m pip install -r scripts/requirements.txt` and install Poppler's
`pdftoppm`. Tests generate their own temporary documents.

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

Run `node scripts/check.mjs book-layout` to check the facing pages, phone
cover, first chapter and typesetting. The sample uses its own river illustration.
The Latin WOFF2 subsets in [public/fonts](public/fonts) come from Fontsource
5.3.1 and ship with their SIL Open Font License notices for
[Cormorant Garamond](public/fonts/cormorant-garamond-OFL.txt),
[EB Garamond](public/fonts/eb-garamond-OFL.txt) and
[Literata](public/fonts/literata-OFL.txt). The reader loads them locally and
uses a serif fallback while they load or if a request fails.

For a new [planned check](specs/river-exe/tasks.md), run
`node scripts/check.mjs <check-name>` after adding its declared tests.
Add the expected cases to cumulative verification when the check passes.

The previous introduction, seven website images and ordered reader links
remain in Git at `93a0303`. See the [edition design](specs/river-exe/design.md)
for the separate private conversion and release process.

## Before a public push, rename or merge

**Hold each operation until its checks pass.** Confirm the installed apps
on this repository as well as the deployment settings. An HTTP error from
a hook does not establish that deploying is disabled.

Use fresh observations from the owner's authenticated `gh` account. Keep
sanitised JSON evidence outside the repository. The following commands only
check local inputs. They do not grant approval or change GitHub.

1. Confirm admin access and the public repository `davidjbclark/peter-conridge`.
   Check the fetch and push URLs for `origin` against
   `https://github.com/davidjbclark/peter-conridge.git`. Fetch and prune tracking
   refs. Compare them with the live default branch and topic tips. Stop if any
   history, destination or access is uncertain.
2. Before **every** push, use a clean, complete checkout. Review the current
   files and each outgoing commit's message, paths and contents, including
   merges, deletions and renames. Check for manuscript text, source files,
   extracted images, private details and credentials. The automated check
   catches known patterns and cannot recognise arbitrary prose. Run
   `node scripts/outgoing-history.mjs BASE HEAD TOPIC` using full commit IDs for
   the verified remote default tip and current local tip, followed by the
   local topic branch name. Never proceed on suspect material or missing data.
3. Inspect GitHub webhooks, Pages, Actions, deployments and all connected
   services for wildcard, default, `master`, `main` and topic triggers.
   Obtain explicit owner confirmation of inactivity for any service whose
   settings cannot be inspected. A known risk still blocks the operation.
   Run `node scripts/protected-main.mjs deployment FILE` with the target
   operation (`push`, `rename` or `merge`), repository, topic, defaultBranch,
   head, inspected scopes, hooks, Pages status, deployment workflows and the
   complete integration list. Record each service as `inactive`,
   `disconnected` or, only with that confirmation, `confirmed-inactive`.
   For a push include `base` too. Use only the returned HTTPS remote and
   commit-specific refspec for one authorised, non-forced topic push without
   tags. Repeat the checks if the target, evidence or revision changes.
4. Before an authorised GitHub branch rename, save the default tip, tracking
   tip, repository visibility, admin access and every open PR including base,
   head, draft and auto-merge state. Reconcile the original Dependabot PRs
   against their live history, including independent closures and merges.
   Leave their enrolment alone. After renaming, refresh tracking refs and
   repeat the snapshot. Run `node scripts/protected-main.mjs rename FILE`
   with `before` and `after` snapshots. Verify the same history and open PRs.
5. Establish **Book checks** on the overhaul draft. Require its GitHub Actions
   result on up-to-date PRs to `main`. Enforce the PR rule for admins with
   zero required approvals and no bypass, direct pushes, force pushes or
   deletion. Read back the default and protection settings. Run
   `node scripts/protected-main.mjs protection FILE` with repository,
   defaultBranch, branch and protection. If the REST response omits
   `bypass_pull_request_allowances`, include the GraphQL `data.repository`
   object as `graph` in both the protection and automatic merge evidence.
   Query `nameWithOwner`, `defaultBranchRef.name` and the default ref's
   `branchProtectionRule` with its `pattern` and
   `bypassPullRequestAllowances(first: 100) { totalCount nodes { id } pageInfo { hasNextPage } }`.
   Verify the rule is for this repository's `main` and the list is empty.
   Missing or conflicting evidence keeps the PR in draft. Use the owner's
   `gh` account for all PR writes.

See [synthetic evidence shapes](tests/protected-main.test.ts) and run
`node scripts/check.mjs protected-main` to exercise these checks locally.
GitHub Actions verifies only the sample. Neither a merge nor a check result
authorises publication.

## Verify an authorised automatic merge

The deployment hold above still applies. Use the following procedure only
after resolving it and confirming the required branch protection.

1. Check `gh auth status --active --hostname github.com` and
   `gh api user --jq .login`. Stop unless the active account is
   `davidjbclark`. Record the intended overhaul PR number, repository, topic,
   main tip and exact reviewed head independently. Use `gh pr view NUMBER`
   with `--repo davidjbclark/peter-conridge` to check them against GitHub.
   Exclude unrelated, cross-repository and Dependabot PRs.
2. Record a failed required **Book checks** run with its PR still open and
   blocked. Review the correction and repeat the outgoing and deployment
   checks. Verify the public host before enrolment. For a live edition save
   the edition digest. For an intentionally offline host confirm the absence
   of the web records independently of the HTTP probe. A timeout alone is
   inconclusive.
3. After the protection check passes, use
   `gh pr ready NUMBER --repo davidjbclark/peter-conridge` for the authorised
   draft. Recheck the owner, open ready state, base and reviewed head. While
   the corrected run is pending and merge is blocked, use
   `gh pr merge NUMBER --repo davidjbclark/peter-conridge --auto --merge --match-head-commit HEAD`.
   Replace NUMBER and HEAD with the verified values. Never bypass protection.
   Retain the ready snapshot and the owner's auto-merge enable event, including
   the method and UTC time. Recheck if the head, base, run or attempt changes.
4. Use the full PR timeline and Actions history. Match the PR, workflow, app,
   run ID and attempt. Save the tested merge revision from the run's checkout,
   its tree and its two parents. Record the latest qualifying failure, pending
   correction and successful completion in order. Use the check's completion
   timestamp for the success observation even when GitHub has already merged.
   Reject superseded results. Read back the final PR head, merge commit and
   `main` tip. Compare the actual merge parents and tree with the tested pair
   and tree. Check the same public host again.
5. Inspect every page of the PR activity timeline on GitHub, including
   changes to auto-merge. Save the evidence privately. For the selected
   enrolment, retain all enable, disable and merge events through completion
   in chronological order. Record the actor's login and UTC timestamp for
   each, and the commit ID on the merge event. Set `timelineComplete` only
   after reviewing the full interval. Set `automatic` only when the GitHub
   activity confirms an automatic merge. These are operator observations.
   A merged PR and an earlier enable event alone are insufficient. Leave
   the result unverified if the cause is unclear or auto-merge was disabled.
   A new enrolment requires fresh evidence.
6. Run `node scripts/auto-merge.mjs FILE` on the sanitised evidence kept
   outside Git, following the [synthetic example](tests/auto-merge.test.ts).
   Exit 2 means pending enrolment, 1 means invalid evidence and 0 requires
   completed proof. Repeat for each intended overhaul PR.

## Check private recovery

Keep the originals, external inventories, private checkout, independent backup
and fresh restore outside this public project. Keep all evidence private.
Run these read-only checks locally. The public workflow uses invented inputs.

- Run `node scripts/source-custody.mjs originals DIRECTORY INVENTORY` on the
  restored PDFs. Use an independent JSON array of name, bytes, pages and
  SHA-256 (`sha256`) for all 20 files. Page counts come from that inventory.
  Keep the archive independently recoverable off the working computer.
- **Hold private pushes** until the installed apps have been reviewed. Before
  each push, verify the private repository ID against the owner's original
  approval, refresh tracking and inspect all access. Set `accessComplete`
  only after checking collaborators, installed apps, webhooks, deploy keys
  and Actions. Leave it false for any unapproved or unknown access. Run
  `node scripts/source-custody.mjs private CHECKOUT RECORD` with the observed
  repository metadata and exact reviewed main commit. Keep originals out.
  Use `converted/` for UTF-8 data, `image-masters/` for PNG, JPEG and WebP,
  and `reconciliation.json` for the private record. Preserve exact bytes
  with Git line-ending conversion disabled in the private checkout.
- Keep every private branch, tracking ref and lightweight tag on the
  approved `main` history. An unmerged branch or a ref to any other object,
  including an annotated tag, stops verification. Check the checkout before
  creating the backup. A clean working tree alone cannot establish this.
- Make a complete `git bundle create BACKUP --all` from the private checkout.
  Save it independently. Restore into a fresh directory with
  `git -c core.autocrlf=false clone --branch main BACKUP RESTORED`.
  Run `node scripts/source-custody.mjs restore RESTORED RECORD` against the
  independently approved commit (`head`), source and bundle locations,
  reconciliation filename, complete file list with path and SHA-256, and
  image paths. The check examines the restore and independently unpacks
  the bundle into an empty repository. It verifies the advertised refs and
  rejects unreachable objects. Retain the original location in the record
  even if the source checkout has been lost.
  See the [invented records](tests/source-custody.test.ts) for field names.

## Convert and check text privately

Use a trusted local checkout with the original reader revision `93a0303`
available, Python 3.12.16, the pinned packages above and Poppler 26.11.0.
Keep all three paths outside this project. Choose a new directory WORK
under a restricted parent outside every repository. Use the independent
INVENTORY from the originals check. Its entries must follow the original
reader order. Do not run the book conversion in CI.

```sh
python -B -X utf8 scripts/convert_text.py ORIGINALS INVENTORY WORK
node scripts/text-fidelity.mjs draft WORK INVENTORY
```

The converter checks the restored files, imports the original homepage
headings and paragraphs and compares pdfplumber with pypdf on each page.
It retains both readings, line runs, fonts, underlining, figure positions
and page breaks in `reconciliation.json`. Coordinates are PDF points
measured from the top left. The small grayscale renders in `proof/`
check for ink at each line. Inspect the originals at reading size for
wording and layout. Keep proof images out of both repositories.

The draft check compares `converted/sections.json` with that record,
including ordered source lines, punctuation, names and list entries.
Candidate readings preserve printed hyphens and omit possible running
numbers from the reading flow only. The raw lines remain in the record.
Inspect every page and each proposed join, split word, running number,
quote, verse and flagged discrepancy individually. Record decisions in
`approvals` only after inspection, one object per confirmed review ID
with its `id` and named `reviewer`. A changed proposal needs fresh review.
Preserve the key order in the source record for the decision digests.
If any evidence differs, retain the draft privately, correct the conversion
and rerun in a fresh WORK. Never infer review from the counts.

Run `node scripts/text-fidelity.mjs reviewed WORK INVENTORY` to require
all the text decisions. This checks the review record only. Keep the
converted data and reconciliation in the separate private checkout.
Image verification, access checks, rights and publication approval remain
separate.

## Reconcile the private pictures

Use the same local tools and restricted parent directory. TEXT is the
previous WORK. Choose a new sibling PICTURES for the illustrated draft.
Keep a separate private OBSERVATIONS file from visual inspection of the
source pages. Its `chapters` object maps each chapter number to an array
of image descriptions in physical order. Its `front` object has the seven
homepage descriptions keyed by filename stem. Its `overlap` object maps
`ladder` to the chapter, PDF page and occurrence as an array of three
one-based numbers. Do not derive these associations from illustration
list numbers.

```sh
python -B -X utf8 scripts/extract_images.py ORIGINALS INVENTORY TEXT PICTURES
node scripts/image-placements.mjs compose PICTURES INVENTORY OBSERVATIONS TEXT
node scripts/image-placements.mjs draft PICTURES INVENTORY OBSERVATIONS
```

The extractor saves pixel-only PNG masters with the PDF orientation and
soft masks applied. It restores the homepage photographs to their displayed
orientation before removing metadata. The seven homepage originals include
the upstream frontispiece. The full ladder photograph in Chapter 9 also
accounts for the homepage crop. Both sources retain separate master records.

The draft uses the position of each picture among the source lines to
place it between reading blocks. A sentence may continue after a figure.
The first part keeps the original paragraph ID and each continuation
points back to it with `continuedFrom`. Review the text on both sides,
captions, credits, image edges and alternative descriptions against the
originals. Keep the illustration list as printed. Check the different
list and picture totals in Chapters 8, 11, 12 and 13 individually.

Only `converted/`, `image-masters/` and `reconciliation.json` belong in
the private checkout. Preserve the independent text record, the picture
inventory, the reader data in `converted/book.json` and the source
observations. For each confirmed entry in `pictures.reviews`, record its
`id`, the `reviewer` and the reviewed `pictures.bookDigest` as `bookDigest`
in `pictureApprovals`. Leave unresolved entries pending. Run
`node scripts/image-placements.mjs reviewed PICTURES INVENTORY OBSERVATIONS`
to require both sets of review records. Neither check grants publication
permission.

## Stage the book privately

Use a clean code checkout at the chosen commit with the locked dependencies
installed. Keep the private checkout, request and evidence on restricted
local storage. Choose a **new** output path outside every checkout, under
an existing private directory. Both staging commands read the source
checkout and build in a disposable sibling of that output path.

Prepare a private JSON request. Use absolute paths without symbolic links.

| Field | Value |
| --- | --- |
| `edition`, `author` | `The Meeting of the Waters` and `Peter Conridge` |
| `code`, `content` | Full 40-character Git commit IDs of the code and private sources |
| `checkout` | Clean private source checkout |
| `files` | Independent inventory of every tracked content file, each with its relative `path` and lowercase `sha256`, as in the recovery check |
| `inventory`, `observations` | Paths to the original inventory and independent picture observations used in conversion |
| `output` | Path for this stage only |
| `review` | Required for a reviewed build. Record the confirmed `code` and `content` revisions with the named `reviewer`. |

For a local reading copy while individual reviews are outstanding, replace
REQUEST with the private request file and OUTPUT with its chosen directory.

```sh
npm run --silent build:proof -- REQUEST
npm run --silent preview:proof -- OUTPUT --port 4323
```

Open `http://127.0.0.1:4323/` on the same machine. The server binds only
to loopback. Stop it with Ctrl+C. This copy carries a **Private proof**
label and cannot qualify for release. It still requires the draft
reconciliation, matching file inventory and exact clean revisions.

After both reviews and the full source comparison, use a fresh request
and output directory for `npm run --silent build:book -- REQUEST`.
Both modes leave the rendered files in `site/` with a private
`stage.json` alongside them. A failed build cannot replace an earlier
stage. After interruption, disregard any leftover `.reader-*` work
directories and retry with a new output path. Keep all stages private
until the separate edition checks, rights and release decision are complete.

## Verify the staged edition

Install the three local Playwright browsers as for the sample. Use the
same clean revisions and private JSON request that produced the stage.

```sh
npm run --silent verify:book -- REQUEST
```

The verifier repeats the source checks and rebuilds in private scratch
space. It compares the ordered text, emphasis, lists, figures and credits
against the independent source record. It also compares the complete file
inventory and actual bytes with the fresh build. Chromium, Firefox and
WebKit then exercise the site over loopback with fresh cold measurements
for both script settings. Any change to the site invalidates the result.

A new `verification-*.json` report beside `stage.json` records both
revisions, the site digest, browser results and pending inspections.
Use these reports privately. A proof can be inspected while reviews are
pending. It cannot produce a release. Rebuild with `build:book` once
the source reviews are complete.

For a reviewed stage, inspect the cover, chapters and all picture
placements on narrow and wide screens against the originals. After the
inspection, add the following fields to the same request. Use absolute
paths outside all checkouts and keep the evidence outside the site.

| Field | Required evidence |
| --- | --- |
| `privateDetails` | Path to a private JSON array of nonempty strings to exclude from the site. Check for other disclosures by hand. |
| `visual` | Path to a separate JSON record containing `code`, `content` and `digest` from the inspected report, the named `reviewer` and individual confirmations `cover`, `chapters` and `pictures`. Set each to true only after inspection. |
| `release` | A new directory outside the stage and checkouts. Omit this field to run verification alone. |

Run verification again. It performs new checks on the same bytes. For a
successful release request, the new directory contains a static `site/`
and a private `receipt.json`. Keep the receipt separate from host files.
These commands never publish. Rights and owner approval remain separate.

## Rehearse a release and recovery

Run `node scripts/check.mjs release-control` for a local rehearsal.
This uses OpenSSL on PATH on Linux, or Git for Windows at
`C:/Program Files/Git/usr/bin/openssl.exe`. A short-lived test certificate,
two loopback HTTPS servers and two invented editions live only for the test.
The rehearsal changes an in-memory pointer. It has no remote host adapter.

Private verification can continue while publication is on hold. A switch
requires two separate decisions for the exact `code`, `content` and `digest`
in the private receipt.

* A named rights reviewer confirms permission for the text, photographs
  and third-party material. Record `reviewer`, `text`, `pictures` and
  `thirdParty` with those three identifiers.
* The owner explicitly authorises publication of those same files.
  Record the owner's account as `owner` and the decision as `publish`
  against all three identifiers.

Keep the original decisions privately. The rehearsal checks the recorded
values and cannot authenticate the people who made them. A missing or
withheld decision, changed file or different revision stops the switch.
Neither a merge nor a receipt authorises publication.

The real host remains on hold. After separate permission to test a host,
check restricted HTTPS staging with and without access, including the
photographs and both forms of every legacy link. Compare response bytes,
content types, redirect destinations and 404s with the verified site.
Keep the previous edition available. Only after owner approval, recheck
the switched site without credentials from the cover to the last page.
If a check fails, restore the previous edition and verify it again. Keep
private records off the host. The rehearsal makes no changes to AWS,
DNS, the domain or existing links.
