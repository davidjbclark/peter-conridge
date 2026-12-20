import { globSync, readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { expect, test } from 'vitest'

const jobs = ['build', 'content', 'browsers']

function workflow() {
  const checks = globSync('.github/workflows/*.{yml,yaml}')
    .map((file) => parse(readFileSync(file, 'utf8')))
    .filter((flow) => flow.on?.pull_request && flow.on?.push &&
      Object.values(flow.jobs ?? {}).some((job: any) => job.name === 'Book checks'))
  expect(checks, 'PR and push workflows requiring Book checks').toHaveLength(1)
  return checks[0]
}

test('runs read-only sample jobs on every default-branch PR and push and always gates them', () => {
  const flow = workflow()
  const branches = ['master', 'main']
  expect(flow.on).toEqual({ pull_request: { branches }, push: { branches } })
  expect(flow.permissions).toEqual({ contents: 'read' })
  expect(flow.env).toEqual({ ASTRO_TELEMETRY_DISABLED: '1' })
  const { publish, ...checks } = flow.jobs
  expect(Object.keys(checks).sort()).toEqual([...jobs, 'gate'].sort())
  const setup = [
    { uses: 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1', with: { 'persist-credentials': false } },
    {
      uses: 'actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce',
      with: { 'node-version-file': '.nvmrc', 'package-manager-cache': false },
    },
  ]
  for (const job of jobs) {
    const install = job === 'browsers'
      ? [{ run: 'npx playwright install --with-deps chromium firefox webkit' }] : []
    expect(flow.jobs[job]).toEqual({
      'runs-on': 'ubuntu-24.04',
      outputs: { report: '${{ steps.verify.outputs.report }}' },
      steps: [...setup, { run: 'npm ci' }, ...install, { id: 'verify', run: `node scripts/check.mjs ci ${job}` }],
    })
  }
  expect(flow.jobs.gate).toEqual({
    name: 'Book checks',
    'runs-on': 'ubuntu-24.04',
    needs: jobs,
    if: 'always()',
    steps: [...setup, {
      run: 'node scripts/book-checks.mjs',
      env: { BOOK_JOBS: '${{ toJSON(needs) }}' },
    }],
  })
  expect(JSON.stringify({ ...flow, jobs: checks })).not.toMatch(/secrets\.|upload-artifact|build:book|deploy|id-token|private/i)
  expect(publish).toEqual({
    'runs-on': 'ubuntu-24.04',
    needs: 'gate',
    if: "github.event_name == 'push' && github.repository == 'davidjbclark/peter-conridge' && " +
      "github.ref == 'refs/heads/main' && github.ref_protected && needs.gate.result == 'success'",
    environment: 'production',
    concurrency: { group: 'cloudflare-production', 'cancel-in-progress': false, queue: 'max' },
    steps: [...setup, { run: 'npm ci --prefix deploy --ignore-scripts' }, {
      run: 'node scripts/cloudflare-publish.mjs',
      env: {
        GH_TOKEN: '${{ github.token }}',
        CLOUDFLARE_ACCOUNT_ID: '${{ vars.CLOUDFLARE_ACCOUNT_ID }}',
        CLOUDFLARE_API_TOKEN: '${{ secrets.CLOUDFLARE_API_TOKEN }}',
      },
    }],
  })
})

type Case = { file: string, title: string, status: string }
type Requirements = Record<string, Record<string, string[]>>
const run = { sha: 'a'.repeat(40), runId: '912', attempt: '2' }

function passingNeeds(required: Requirements) {
  return Object.fromEntries(jobs.map((job) => {
    const cases = Object.entries(required[job]).flatMap(([file, titles]) =>
      titles.map((title) => ({ file, title, status: 'passed' })))
    const report = JSON.stringify({ ...run, job, cases })
    return [job, { result: 'success', outputs: { report } }]
  }))
}

async function gate() {
  workflow()
  const path = '../scripts/book-checks.mjs'
  const { requiredJobs, verifyJobs } = await import(/* @vite-ignore */ path)
  const needs = passingNeeds(requiredJobs)
  expect(() => verifyJobs(needs, run)).not.toThrow()
  return { requiredJobs, needs, verifyJobs }
}

test('rejects an omitted real-reader Firefox result even when all sample checks pass', async () => {
  const { needs, verifyJobs } = await gate()
  const report = JSON.parse(needs.browsers.outputs.report)
  const actual = (report.cases as Case[]).filter(({ file }) => file === 'tests/static-reader.spec.ts')
  expect(actual.map(({ title }) => title).sort()).toEqual(['chromium', 'firefox', 'webkit'].flatMap(engine => [
    engine + ' / keeps the original reading links with unusable storage',
    engine + ' / reads the published edition and its photographs without scripts',
    engine + ' / resumes the last passage in a new reading session',
  ]))
  report.cases = report.cases.filter((row: Case) => !actual.includes(row) || row.title !==
    'firefox / resumes the last passage in a new reading session')
  needs.browsers.outputs.report = JSON.stringify(report)
  expect(() => verifyJobs(needs, run)).toThrow()
})

test('requires all suites, all three engines and every reading, mobile, accessibility and budget case', async () => {
  const { requiredJobs, needs, verifyJobs } = await gate()
  const files = Object.values(requiredJobs as Requirements).flatMap(Object.keys)
  expect(files.sort()).toEqual(globSync('tests/*.{test,spec}.ts').map((file) => file.replaceAll('\\', '/')).sort())
  expect(requiredJobs.build['tests/sample.test.ts']).toEqual(['renders a readable static sample without PDFs or AWS'])
  expect(requiredJobs.content['tests/section-data.test.ts'].length).toBeGreaterThan(0)
  const report = JSON.parse(needs.browsers.outputs.report)
  const cases: Case[] = report.cases
  const omit = (matches: (item: Case) => boolean) => {
    const remaining = cases.filter((item) => !matches(item))
    expect(remaining.length).toBeLessThan(cases.length)
    const subset = structuredClone(needs)
    subset.browsers.outputs.report = JSON.stringify({ ...report, cases: remaining })
    expect(() => verifyJobs(subset, run)).toThrow()
  }
  for (const engine of ['chromium', 'firefox', 'webkit']) {
    omit(({ title }) => title.startsWith(engine + ' / '))
    for (const suite of ['book-links', 'accessible-reading', 'transfer-budget']) {
      omit(({ title, file }) => file === `tests/${suite}.spec.ts` && title.startsWith(engine + ' / '))
    }
  }
  for (const keyword of ['rotates', 'skips running', '390x844', '1440x900']) {
    const example = cases.find(({ title }) => title.includes(keyword))
    omit((item) => item === example)
  }
})

test('rejects missing, cancelled, skipped, failed, duplicated, malformed or stale job evidence', async () => {
  const { needs, verifyJobs } = await gate()
  for (const job of jobs) {
    const broken = structuredClone(needs)
    delete broken[job]
    expect(() => verifyJobs(broken, run)).toThrow()
    for (const result of ['skipped', 'cancelled', 'failure', 'pending']) {
      broken[job] = { ...needs[job], result }
      expect(() => verifyJobs(broken, run)).toThrow()
    }
    const report = JSON.parse(needs[job].outputs.report)
    const [first, ...rest] = report.cases
    const rejected = (raw: string) => {
      broken[job] = { result: 'success', outputs: { report: raw } }
      expect(() => verifyJobs(broken, run)).toThrow()
    }
    rejected('')
    rejected('{')
    for (const patch of [
      { sha: 'b'.repeat(40) }, { runId: '911' }, { attempt: '1' }, { job: 'another' },
      { cases: [] }, { cases: rest }, { cases: [first, first, ...rest] },
      { cases: [{ ...first, title: 'different' }, ...rest] },
      { cases: [{ ...first, file: 'different' }, ...rest] },
      ...['skipped', 'failed', 'pending'].map((status) => ({ cases: [{ ...first, status }, ...rest] })),
    ]) rejected(JSON.stringify({ ...report, ...patch }))
  }
})
