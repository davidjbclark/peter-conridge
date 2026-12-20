import { execFileSync, spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { currentRun, required, requiredJobs, verifyCases } from './book-checks.mjs'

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

function checkFile(file, expected = [], observed) {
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
  for (const { title, status } of cases) observed?.push({ file, title, status })
  console.log(`${file}: ${cases.length} run, ${failures.length} failed, 0 skipped`)
  return failures
}

function buildSample() {
  const build = run(['--run', 'build'])
  if (build.status !== 0) throw new Error(build.stdout + build.stderr)
}

function prepareContentChecks() {
  // Only on the disposable Ubuntu Actions runner. Local checks use the
  // operator's pinned environment and never install system software.
  if (process.env.GITHUB_ACTIONS !== 'true' || process.platform !== 'linux') return
  const environment = mkdtempSync(resolve(process.env.RUNNER_TEMP, 'conversion-'))
  const options = { stdio: 'inherit', timeout: 120_000 }
  execFileSync('python3.12', ['-m', 'venv', environment], options)
  process.env.PATH = `${environment}/bin:${process.env.PATH}`
  execFileSync('python', ['-m', 'pip', 'install', '--no-cache-dir', '-r', 'scripts/requirements.txt'], options)
  if (spawnSync('pdftoppm', ['-v']).status !== 0) {
    execFileSync('sudo', ['apt-get', 'update'], options)
    execFileSync('sudo', ['apt-get', 'install', '-y', 'poppler-utils'], options)
  }
}

function runJob(job) {
  if (!Object.hasOwn(requiredJobs, job) || !process.env.GITHUB_OUTPUT) {
    throw new Error('Expected an Actions job and output file')
  }
  const identity = currentRun()
  if (job === 'content') prepareContentChecks()
  if (job === 'build') {
    const failures = bootstrap()
    if (failures.length) return failures
  } else {
    buildSample()
  }
  // Collect actual JSON results, including a fresh smoke result after the
  // bootstrap's dependency, type, build and empty-selection checks.
  const cases = []
  const failures = Object.entries(requiredJobs[job]).flatMap(([file, titles]) => checkFile(file, titles, cases))
  if (failures.length) return failures
  verifyCases(job, cases)
  if (currentRun().sha !== identity.sha) throw new Error('Revision changed during verification')
  const report = JSON.stringify({ ...identity, job, cases })
  appendFileSync(process.env.GITHUB_OUTPUT, `report=${report}\n`)
  return []
}

function check(name) {
  if (name === 'ci') return runJob(process.argv[3])
  if (name === 'sample-build') return bootstrap()
  if (requested === 'all') {
    return Object.entries(required[name]).flatMap(([file, titles]) => checkFile(file, titles))
  }
  const tasks = ['river-exe', 'cloudflare-reader'].flatMap(id =>
    JSON.parse(readFileSync(`specs/${id}/spec.json`, 'utf8')).tasks)
  const files = tasks.find((task) => task.check === name)?.tests
  if (!files?.length) throw new Error('Unknown or empty check')
  for (const file of files) {
    if (!/^tests\/[a-z0-9-]+\.(test|spec)\.ts$/.test(file) || !existsSync(file)) {
      throw new Error(`Missing or invalid test path: ${file}`)
    }
  }
  buildSample()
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
