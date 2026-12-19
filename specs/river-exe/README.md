# The Meeting of the Waters

**Requirements for review** · Peter Conridge's illustrated book

The site should feel like opening a well-loved copy of the book. A reader can start with the first chapter, choose another chapter from the contents and read through the end matter on a phone or computer. The photographs belong alongside the writing.

[The Lemmings case](spec.json) contains the original brief, acceptance examples and open decisions. The [case record](record.json) tracks approvals and checks. Design and implementation planning follow requirements approval.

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

For example, Chapter 12 has two pictures on its 34th PDF page. A conversion that keeps one image per page would silently drop one. Check the original page, nearby paragraphs and credits when resolving a mismatch. A matching count cannot detect two swapped photos.

The existing homepage also has Peter's introduction, a portrait, a pebble image and five photographs. The proposal is to use the introduction as front matter and retain those images within the book. Check for overlap with the chapters first.

## Storage and permission choices

Keep the original files in a private, backed-up archive. Use selectable HTML for the chapters, with responsive copies of the pictures. Serve only the finished edition over HTTPS. The current files occupy about 81 MB. The AWS bill and current hosting arrangements are unknown, so this is a way to remove the PDF dependency without promising a specific saving.

The current AWS links are public. Removing those links from the website leaves the originals accessible and potentially billable. Retiring them is a separate owner decision after the backup and replacement have been verified.

| Option | Cost and access | Implication |
| --- | --- | --- |
| Private source archive and static publication | [Cloudflare static assets](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) have no added storage charge and free static requests. Domain registration, private backup and any dynamic services are separate. | Recommended. Build privately and upload the finished pages and pictures. Public tests can use sample material. |
| Separate private content repository | A private repository can version the converted content. CI usage and storage depend on the account and plan. | Useful for multiple editors. Only a trusted release should have access. Keep PDFs outside GitHub. |
| Converted content in this public repository | A public checkout contains a ready-to-copy edition. [GitHub's terms](https://docs.github.com/en/site-policy/github-terms/github-terms-of-service#5-license-grant-to-other-users) permit viewing and forking. | Simplest public build, least control over the source. The existing site photos are already in Git history. |

**Reading permission.** Under [UK guidance](https://www.gov.uk/copyright), original writing and photographs receive automatic copyright protection. For free reading, use an owner-approved notice granting personal reading and reserving other rights, subject to legal exceptions. Keep software terms separate. Confirm attribution and permission for each contributor's work, including [third-party material](https://www.gov.uk/using-somebody-elses-intellectual-property/copyright). Publication makes the displayed words and photos copyable even when originals stay private.

[CC BY-NC-ND 4.0](https://creativecommons.org/licenses/by-nc-nd/4.0/) is an option if the rights holders also want readers to redistribute unmodified copies noncommercially with attribution. Those permissions cannot be withdrawn from compliant recipients. No licence has been applied.

## Delivery baseline

The repository is public. GitHub reports an unprotected `master`, no `main`, Actions enabled and auto-merge available. Five existing Dependabot PRs target `master`. Preserve them and exclude them from this overhaul's automatic merges. Check for external deployments tied to the old name before renaming. GitHub explains [branch renaming](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-branches-in-your-repository/renaming-a-branch) and [per-PR auto-merge](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/incorporating-changes-from-a-pull-request/automatically-merging-a-pull-request).

The old checkout has no test script. Its locked install failed building `canvas` on Node 26.13.0. This is an environment and dependency failure. It provides no evidence about reader behaviour.
