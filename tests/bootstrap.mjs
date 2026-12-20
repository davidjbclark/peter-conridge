import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'

// Only fixed commands go through the shell, including npm.cmd on Windows.
function run(command, expected = [0]) {
  const result = spawnSync(command, {
    shell: true,
    encoding: 'utf8',
    timeout: 120_000,
    env: { ...process.env, CI: '1', NO_COLOR: '1', ASTRO_TELEMETRY_DISABLED: '1' },
  })
  if (result.error) throw result.error
  if (!expected.includes(result.status)) {
    throw new Error(`${command} exited ${result.status}\n${result.stdout}\n${result.stderr}`)
  }
  return result
}

function checkSample() {
  const root = JSON.parse(readFileSync('package-lock.json', 'utf8')).packages['']
  const viewers = Object.keys({ ...root.dependencies, ...root.devDependencies })
    .filter((name) => name.startsWith('@react-pdf-viewer/'))
  assert.equal(
    viewers.length,
    0,
    `Expected no PDF viewers in the root lock entry, found ${viewers.length} (${viewers.join(', ')})`,
  )

  run('git check-ignore --quiet -- build/preview/index.html')
  run('npm run typecheck')
  const started = Date.now()
  run('npm run build')
  for (const file of readdirSync('build/preview', { recursive: true })) {
    assert.doesNotMatch(file, /\.pdf$/i, `Unexpected PDF in preview: ${file}`)
    if (/\.html$/i.test(file) && statSync(`build/preview/${file}`).mtimeMs < started) {
      throw new Error(`The build left an old preview page in place: ${file}`)
    }
  }

  const smoke = run('npm --silent test -- tests/sample.test.ts --reporter=json', [0, 1])
  const report = JSON.parse(smoke.stdout)
  const [test] = report.testResults[0].assertionResults
  const name = 'renders a readable static sample without PDFs or AWS'
  if (report.numTotalTests !== 1 || test?.fullName.trim() !== name) {
    throw new Error('Expected exactly the named Vitest smoke test')
  }
  const failure = test.failureMessages?.find((message) => /AssertionError:/.test(message))
  if (smoke.status === 1 && test.status === 'failed' && failure) assert.fail(failure)
  if (smoke.status || !report.success || report.numPassedTests !== 1 || test.status !== 'passed') {
    throw new Error(`Smoke test skipped or interrupted: ${smoke.stdout}\n${smoke.stderr}`)
  }

  const missing = run('npm --silent test -- tests/absent-selection.test.ts', [1])
  if (!/No test files found/i.test(missing.stdout + missing.stderr)) {
    throw new Error('Missing selection did not produce a Vitest no-files diagnostic')
  }
  console.log(`Vitest passed 1, skipped 0 — ${name}. Missing selection refused.`)
}

try {
  checkSample()
  console.log('PASS sample-build')
} catch (error) {
  console.error(error)
  console.error(error instanceof assert.AssertionError ? 'ASSERT sample-build' : 'BLOCKED sample-build')
  process.exitCode = 1
}
