import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { stripVTControlCharacters } from 'node:util'

// The bootstrap checks its own named smoke case. Register subsequent cases here
// on green, independently of the files available for a focused red run.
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
  'rotates the same chapter without reload and wraps its long caption',
  'reflows the book at 200% zoom',
]
const coldViews = ['/', '/chapter/12/'].flatMap((path) =>
  ['390x844', '1440x900'].flatMap((size) =>
    ['on', 'off'].map((mode) => `measures ${path} at ${size} with scripts ${mode}`)))
const required = {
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
}
const requested = process.argv[2]
const label = requested === 'all' ? 'sample-verification' : requested

function run(args, timeout = 180_000) {
  const result = spawnSync(process.execPath, args, {
    timeout,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, CI: '1', NO_COLOR: '1', ASTRO_TELEMETRY_DISABLED: '1' },
  })
  if (result.error) throw result.error
  if (result.status === null) throw new Error(`Interrupted: node ${args.join(' ')}`)
  return result
}

function bootstrap() {
  const { status, stdout, stderr } = run(['tests/bootstrap.mjs'], 540_000)
  process.stdout.write(stdout)
  process.stderr.write(stderr)
  if (status === 0 && /^PASS sample-build$/m.test(stdout)) return []
  if (status === 1 && /^ASSERT sample-build$/m.test(stderr)) return ['Sample assertion failed']
  throw new Error('Sample verification was incomplete')
}

function vitestCases(report, file) {
  const [suite] = report.testResults
  if (report.testResults.length !== 1 || resolve(suite.name) !== resolve(file)) {
    throw new Error(`Wrong Vitest selection for ${file}`)
  }
  return suite.assertionResults.map((test) => ({
    title: test.fullName,
    status: test.status,
    message: test.failureMessages.join('\n'),
  }))
}

function browserCases(report, file) {
  if (report.errors.length) throw new Error(report.errors[0].message)
  if (report.suites.some((suite) => resolve(report.config.rootDir, suite.file) !== resolve(file))) {
    throw new Error(`Wrong Playwright selection for ${file}`)
  }
  function specs(suite) {
    return [...suite.specs, ...(suite.suites ?? []).flatMap(specs)]
  }
  return report.suites.flatMap(specs).flatMap((spec) => spec.tests.map((test) => {
    if (test.expectedStatus !== 'passed' || test.results.length !== 1) {
      throw new Error(`Expected one unskipped run of ${spec.title}`)
    }
    const [result] = test.results
    return {
      title: `${test.projectName} / ${spec.title}`,
      status: result.status,
      message: stripVTControlCharacters(result.error?.message ?? ''),
    }
  }))
}

function checkFile(file, expected = []) {
  const browser = file.endsWith('.spec.ts')
  const args = browser ? ['node_modules/@playwright/test/cli.js', 'test'] : ['--run', 'test', '--']
  const { status, stdout, stderr } = run([...args, file, '--reporter=json'])
  if (stderr) process.stderr.write(stderr)
  const report = JSON.parse(stdout)
  const cases = browser ? browserCases(report, file) : vitestCases(report, file)
  if (!cases.length) throw new Error(`No tests ran in ${file}`)
  for (const title of expected) {
    if (!cases.some((test) => test.title === title)) throw new Error(`Missing ${file} / ${title}`)
  }
  const failures = []
  for (const test of cases) {
    if (test.status === 'passed') continue
    const detail = `${file} / ${test.title} (${test.status})\n${test.message}`
    const assertion = browser ? /^(Error: )?expect\(/ : /^AssertionError:/
    if (test.status !== 'failed' || !assertion.test(test.message)) {
      throw new Error(detail)
    }
    failures.push(detail)
  }
  if (status !== (failures.length ? 1 : 0)) throw new Error(`Inconsistent result for ${file}`)
  console.log(`${file}: ${cases.length} run, ${failures.length} failed, 0 skipped`)
  return failures
}

function check(name) {
  if (name === 'sample-build') return bootstrap()
  if (requested === 'all') {
    return Object.entries(required[name]).flatMap(([file, titles]) => checkFile(file, titles))
  }
  const { tasks } = JSON.parse(readFileSync('specs/river-exe/spec.json', 'utf8'))
  const files = tasks.find((task) => task.check === name)?.tests
  if (!files?.length) throw new Error('Unknown or empty check')
  for (const file of files) {
    if (!/^tests\/[a-z0-9-]+\.(test|spec)\.ts$/.test(file) || !existsSync(file)) {
      throw new Error(`Missing or invalid test path: ${file}`)
    }
  }
  const build = run(['--run', 'build'])
  if (build.status !== 0) throw new Error(build.stdout + build.stderr)
  return files.flatMap((file) => checkFile(file, required[name]?.[file]))
}

try {
  const checks = requested === 'all' ? ['sample-build', ...Object.keys(required)] : [requested]
  const failures = checks.flatMap(check)
  if (failures.length) {
    console.error(failures.join('\n'))
    console.error(`ASSERT ${label}`)
    process.exitCode = 1
  } else {
    console.log(`PASS ${label}`)
  }
} catch (error) {
  console.error(error)
  console.error(`BLOCKED ${label}`)
  process.exitCode = 1
}
