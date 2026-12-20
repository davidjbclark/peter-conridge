import { execFileSync } from 'node:child_process'

// Register expected cases independently of test discovery and result files.
// Local verification and the Actions gate both use the same list.
const browserProjects = ['chromium', 'firefox', 'webkit']
const journeys = [
  'opens every section directly and from the ordered contents',
  'reads without scripts through history and end matter back to the cover',
  'resolves both slash variants of all legacy bookmarks',
  'returns a real 404 with a working path back to contents',
]
const accessibility = [
  'skips running navigation and follows the reading order by keyboard',
  'keeps the Chapter 12 heading in view after skipping at 320px with 100% type',
  'keeps the Chapter 12 heading in view after skipping at 320px with 200% type',
  'exposes named landmarks, readable contrast and selectable prose',
  'keeps controls and text unclipped from 320px through desktop and enlarged type',
  'keeps three-digit reference and illustration numbers on the page at 320px with 200% type',
  'rotates the same chapter without reload and wraps its long caption',
  'reflows the book at 200% zoom',
]
const coldViews = ['/', '/chapter/12/'].flatMap((path) =>
  ['390x844', '1440x900'].flatMap((size) =>
    ['on', 'off'].map((mode) => `measures ${path} at ${size} with scripts ${mode}`)))
export const required = {
  'cloudflare-publish': {
    'tests/cloudflare-publish.test.ts': [
      'pins the existing Worker and only the reviewed static directory',
      'checks current protected main just before uploading and refuses a stale queued revision',
      'verifies both live names, web bytes, redirects and real missing pages after upload',
    ],
    'tests/static-reader.spec.ts': browserProjects.flatMap(engine => [
      engine + ' / reads the published edition and its photographs without scripts',
      engine + ' / resumes the last passage in a new reading session',
      engine + ' / keeps the original reading links with unusable storage',
    ]),
  },
  'static-edition': {
    'tests/static-edition.test.ts': [
      'previews the paginated edition and eight legacy redirects by default',
      'accepts shared reviewed fonts and rejects extra or replaced pictures even after a revert',
    ],
  },
  'section-data': {
    'tests/section-data.test.ts': [
      'renders 21 ordered sections with stable blocks and rejects invalid book data',
    ],
  },
  'book-links': {
    'tests/book-links.spec.ts': browserProjects.flatMap((project) =>
      journeys.map((title) => `${project} / ${title}`)),
    'tests/link-check.test.ts': ['ships a static error page and refuses a broken reading link'],
  },
  'accessible-reading': {
    'tests/accessible-reading.spec.ts': browserProjects.flatMap((project) =>
      accessibility.map((title) => `${project} / ${title}`)),
  },
  'transfer-budget': {
    'tests/transfer-budget.test.ts': [
      'refuses speculative downloads of other pages and their photographs',
      'rejects an unrelated photograph or chapter fetched without a preload hint',
      'counts response headers and every transfer up to exactly 1000000 bytes',
      'counts compressed script bodies up to exactly 50000 bytes',
    ],
    'tests/transfer-budget.spec.ts': browserProjects.flatMap((project) =>
      coldViews.map((title) => `${project} / ${title}`)),
  },
  'book-checks': {
    'tests/book-checks.test.ts': [
      'rejects an omitted real-reader Firefox result even when all sample checks pass',
      'runs read-only sample jobs on every default-branch PR and push and always gates them',
      'requires all suites, all three engines and every reading, mobile, accessibility and budget case',
      'rejects missing, cancelled, skipped, failed, duplicated, malformed or stale job evidence',
    ],
  },
  'protected-main': {
    'tests/outgoing-history.test.ts': [
      'refuses deleted originals and private output even when the current file list passes',
      'inspects all merge parents, renamed files and disguised source bytes',
      'binds a clean review to the exact outgoing commit, trusted base and public topic destination',
    ],
    'tests/protected-main.test.ts': [
      'holds pushes, renames and merges until all deployment triggers are accounted for',
      'preserves the default tip, admin access and every open PR through the rename',
      'requires strict GitHub Actions Book checks on main with no direct or administrative bypass',
    ],
  },
  'auto-merge': {
    'tests/auto-merge.test.ts': [
      'only accepts owner gh enrolment of the intended ready PR under strict protection',
      'keeps pending enrolment distinct and requires a fresh successful check after the blocked revision',
      'verifies the tested tree, final head and main merge parents without changing the live edition',
      'refuses contradictory commit identities even if the main tip and timeline agree',
      'requires uninterrupted owner auto-merge through the recorded merge event',
    ],
  },
  'source-custody': {
    'tests/source-custody.test.ts': [
      'refuses originals in private history even after deletion or disguise',
      'accepts converted material only for the verified restricted private repository and reviewed commit',
      'matches all twenty independent original digests after archive recovery',
      'requires a clean full-history restore with the approved files, reconciliation and every image',
      'refuses private checkout refs outside the approved main ancestry',
      'checks every advertised bundle ref even when only the approved head is restored',
      'recovers without the source and independently refuses unreviewed refs in the restored repository',
    ],
  },
  'text-fidelity': {
    'tests/text-fidelity.test.ts': [
      'detects reordered paragraphs and changes to verse, emphasis, quotations and credits',
      'maps both extractions to rendered pages and requires individual review of layout changes',
      'retains short styled prose across interruptions and ordinary wraps beside verse',
    ],
  },
  'image-placements': {
    'tests/image-placements.test.ts': [
      'refuses swapped alternatives, picture identities and changed captions at unchanged counts',
      'keeps repeated masked photos in a split passage and orients the ladder without metadata',
    ],
  },
  'book-layout': {
    'tests/page-turns.spec.ts': browserProjects.flatMap((project) => [
      `${project} / turns one page per sideways swipe and crosses section boundaries in both directions`,
      `${project} / fits the cover, contents, pictures and end matter into the available height`,
      `${project} / reaches every photograph and contents link without vertical scrolling`,
      `${project} / groups horizontal trackpad momentum and keeps the reading position on rotation`,
    ]),
    'tests/book-layout.spec.ts': browserProjects.flatMap((project) => [
      `${project} / rejects a different known picture as the sample frontispiece`,
      `${project} / places the full frontispiece and reading links at 1440px`,
      `${project} / places the full frontispiece and reading links at 390px`,
      `${project} / opens Chapter 1 with the panorama above the heading and readable prose`,
    ]),
  },
  'responsive-photos': {
    'tests/responsive-photos.spec.ts': browserProjects.flatMap((project) => [
      `${project} / selects uncropped WebP cover and panorama at 390px`,
      `${project} / selects uncropped WebP cover and panorama at 1440px`,
      `${project} / uses a compatible fallback and keeps a small portrait at natural size`,
      `${project} / loads compact chapter details when native lazy loading is unavailable`,
      `${project} / reserves space and keeps reading links usable during and after image failure`,
    ]),
  },
  'reading-rights': {
    'tests/reading-rights.test.ts': [
      'shows free personal reading terms and legal exceptions only on the cover',
      'retains original credits with the right picture and separates software terms',
      'refuses disclosures in prose, metadata, alternatives, filenames and output bytes without echoing them',
    ],
  },
  'trusted-build': {
    'tests/trusted-build.test.ts': [
      'rejects missing responsive cover candidates and requires pinned clean independent inputs',
      'refuses missing detail variants, sample substitution, unsafe assets and executable manuscript data',
      'stages a fresh private proof and a separate reviewed edition after an interrupted render',
    ],
  },
  'edition-proof': {
    'tests/edition-proof.test.ts': [
      'compares ordered text, emphasis, verse, list numbering, citations and picture placements',
      'rejects swapped image bytes, metadata, unexpected files and changed routing on a staged copy',
      'issues a private receipt only for reviewed unchanged bytes and complete fresh real reader evidence',
    ],
  },
  'release-control': {
    'tests/release-control.test.ts': [
      'keeps private verification separate from permission to switch these exact files',
      'rehearses restricted HTTPS, anonymous reading, rollback and repeat on a disposable host',
    ],
  },
}

const suites = Object.values(required).flatMap(Object.entries)
export const requiredJobs = {
  build: { 'tests/sample.test.ts': ['renders a readable static sample without PDFs or AWS'] },
  content: Object.fromEntries(suites.filter(([file]) => file.endsWith('.test.ts'))),
  browsers: Object.fromEntries(suites.filter(([file]) => file.endsWith('.spec.ts'))),
}

export function currentRun() {
  const { GITHUB_SHA: sha, GITHUB_RUN_ID: runId, GITHUB_RUN_ATTEMPT: attempt } = process.env
  const checkout = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
  if (sha !== checkout || !/^[1-9]\d*$/.test(runId) || !/^[1-9]\d*$/.test(attempt)) {
    throw new Error('Missing run identity or checkout differs from the tested revision')
  }
  return { sha, runId, attempt }
}

export function verifyCases(job, cases) {
  const remaining = new Set()
  for (const [file, titles] of Object.entries(requiredJobs[job])) {
    if (!titles.length) throw new Error(`Missing required cases in ${file}`)
    for (const title of titles) remaining.add(JSON.stringify([file, title]))
  }
  if (!remaining.size || !Array.isArray(cases)) throw new Error(`Missing cases for ${job}`)
  for (const { file, title, status } of cases) {
    if (status !== 'passed' || !remaining.delete(JSON.stringify([file, title]))) {
      throw new Error(`Unsuccessful, unexpected or duplicate case in ${job}`)
    }
  }
  if (remaining.size) throw new Error(`Missing ${remaining.size} required cases in ${job}`)
}

export function verifyJobs(needs, run) {
  const jobs = Object.keys(requiredJobs)
  if (Object.keys(needs).length !== jobs.length) throw new Error('Unexpected job list')
  for (const job of jobs) {
    if (needs[job]?.result !== 'success') throw new Error(`Unsuccessful job: ${job}`)
    const report = JSON.parse(needs[job].outputs.report)
    if (report.job !== job || report.sha !== run.sha ||
        report.runId !== run.runId || report.attempt !== run.attempt) {
      throw new Error(`Wrong job, revision or run for ${job}`)
    }
    verifyCases(job, report.cases)
  }
}

// The gate runs in a fresh checkout without installing project dependencies.
if (import.meta.main) {
  try {
    verifyJobs(JSON.parse(process.env.BOOK_JOBS), currentRun())
    console.log('All required book checks passed on the tested revision.')
  } catch {
    console.error('Book checks failed. Review all three job results and rerun the full workflow.')
    process.exitCode = 1
  }
}
