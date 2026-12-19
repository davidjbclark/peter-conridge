# The Meeting of the Waters

**Requirements for review** · Peter Conridge's illustrated book

The site should feel like opening a well-loved copy of the book. A reader can start with the first chapter, choose another chapter from the contents and read through the end matter on a phone or computer. The photographs belong alongside the writing.

[The Lemmings case](spec.json) contains the original brief, acceptance examples and open decisions. The [case record](record.json) tracks approvals and checks. Design and implementation planning follow requirements approval.

**Decision recorded.** The owner wants free personal reading with all other rights reserved. PDFs stay outside GitHub. The linked edition can be processed without editable Word files.

## Proposed phases

| Phase | What a reader or maintainer can verify |
| --- | --- |
| 1. Project and delivery | A clean checkout builds and tests a representative sample using supported tools. Protected `main` admits the intended ready PRs after required checks pass. A code merge cannot publish sample content. |
| 2. Complete edition | Reconcile the text, photographs and end matter against the private originals. Retain every image placement and resolve discrepancies before publishing. |
| 3. Reading experience | A warm, gently worn page frames clear type and full photographs. Readers can start, jump between sections, follow the book in order and revisit a link on mobile or desktop. |
| 4. Release verification | Check the actual illustrated edition independently of the sample. Confirm rights, reading order, responsive layout, performance and independence from AWS. Leave the existing public edition in service until a verified replacement is ready and the switch is authorised. |

**Proposed lightweight reading test.** Read and navigate without JavaScript. For the opening and a photo-heavy chapter, limit the first view to 1 MB transferred, including at most 50 KB of compressed client scripts. Test a phone and desktop with a cold cache. If approved, exceeding either limit would block release.

## What the existing edition contains

The reader at revision `93a0303` links to 18 chapters, References and Illustrations. The 20 files total 80,677,793 bytes and 500 pages. The chapters account for 487 pages. The four reference pages contain 138 numbered entries and the nine illustration pages contain 299. Text extraction retains Unicode punctuation. This inventory still needs a page-by-page fidelity check.

Two local checks counted 305 placed images. The difference from the illustration list is concentrated in four chapters. A placement can represent more than one subject, and an entry need not have its own image. Preserve what appears on the page and preserve the list as written. Never pair captions by position alone.

| Chapter | Image placements | List entries | Original numbers |
| --- | ---: | ---: | --- |
| 8 | 17 | 18 | 113–130 |
| 11 | 13 | 12 | 158–169 |
| 12 | 41 | 39 | 170–208 |
| 13 | 25 | 21 | 209–229 |
| Other 14 chapters | 209 | 209 | Remaining entries |

For example, Chapter 12 has two pictures on its 34th PDF page (printed page 316). A house appears above a passage and a weir below it. Keeping one image per page would lose a photograph. Moving both to the top would preserve the count and lose their context.

The existing homepage also has Peter's introduction, a portrait, a pebble image and five photographs. The proposal is to use the introduction as front matter and retain those images within the book. Check for overlap with the chapters first. The ladder photograph relies on EXIF orientation 8. Check that it stays upright when resizing or removing metadata.

## Where to keep the book

Keep the original files in a private, backed-up archive. Use selectable HTML for the chapters, with responsive copies of the pictures. Serve only the finished edition over HTTPS. The current files occupy about 81 MB. The AWS bill and current hosting arrangements are unknown, so this is a way to remove the PDF dependency without promising a specific saving.

The current AWS links are public. Removing those links from the website leaves the originals accessible and potentially billable. Retiring them is a separate owner decision after the backup and replacement have been verified.

| Location for converted material | Access and recovery | Cost and maintenance |
| --- | --- | --- |
| Private archive outside GitHub, optionally with local Git | Recommended for one stable edition. Keep an encrypted working copy and separate recoverable backup. Public CI never needs private credentials. | No new service fee if existing storage suffices. The maintainer handles backups, restores and the private release build. |
| Separate private GitHub repository | Convenient history and collaboration. Restrict access to editors and a trusted release process. Copies still need an independent backup. | [GitHub Free includes private repos](https://docs.github.com/en/get-started/learning-about-github/githubs-plans). [Private Actions usage](https://docs.github.com/en/billing/concepts/product-billing/github-actions) can exceed plan allowances. [Private branch protection](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches) needs a paid plan. |
| This public repository | Anyone can obtain the converted source and history. [GitHub's terms](https://docs.github.com/en/site-policy/github-terms/github-terms-of-service#5-license-grant-to-other-users) allow viewing and forking. Existing site photos are already in Git history. | Simplest build. Standard public Actions runners and public branch protection are available free. |

Readers download the same finished pages in all three cases. A separate checkout adds work at build time. No reader needs to contact a repository. [Cloudflare static assets](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) have no additional storage charge and free static requests. Domain registration, private backup and any dynamic services are separate.

## Reading permission

Under [UK guidance](https://www.gov.uk/copyright), original writing and photographs receive automatic copyright protection. Keep software terms separate. Preserve attribution and check that permissions cover the web edition, including [third-party material](https://www.gov.uk/using-somebody-elses-intellectual-property/copyright). Publication makes the displayed words and photos copyable even when originals stay private.

Proposed reader notice, subject to the relevant rights holders' permission

> This book is free to read here for personal use. All other rights are reserved by the respective rights holders. Please obtain permission before republishing or making commercial use of the text or images, except where permitted by law.

The chosen permission is narrower than [CC BY-NC-ND 4.0](https://creativecommons.org/licenses/by-nc-nd/4.0/), which allows noncommercial redistribution of unchanged copies with attribution. No Creative Commons licence has been applied.

## Delivery baseline

The repository is public. GitHub reports an unprotected `master`, no `main`, Actions enabled and auto-merge available. Five existing Dependabot PRs target `master`. Preserve them and exclude them from this overhaul's automatic merges. Check for external deployments tied to the old name before renaming. GitHub explains [branch renaming](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-branches-in-your-repository/renaming-a-branch) and [per-PR auto-merge](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/incorporating-changes-from-a-pull-request/automatically-merging-a-pull-request).

The old checkout has no test script. Its locked install failed building `canvas` on Node 26.13.0. This is an environment and dependency failure. It provides no evidence about reader behaviour.
