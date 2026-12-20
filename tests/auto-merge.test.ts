import { existsSync } from 'node:fs'
import { expect, test } from 'vitest'

const repository = 'davidjbclark/peter-conridge'
const owner = 'davidjbclark'
const topic = 'codex/meeting-of-the-waters'
const [base, oldHead, head, tested, tree, merged, previousTest] = [...'abcdef1'].map((digit) => digit.repeat(40))
const at = (minute: number) => `2026-12-19T10:0${minute}:00Z`

function evidence() {
  const target = { repository, number: 42, topic, head, base, baseBranch: 'main' }
  const pending = {
    ...target, name: 'Book checks', appId: 15368, workflow: '.github/workflows/book-checks.yml',
    event: 'pull_request', runId: 103, attempt: 1, status: 'in_progress', conclusion: null,
    tested, parents: [base, head], tree, observedAt: at(3), pullState: 'OPEN', mergeStateStatus: 'BLOCKED',
  }
  const blocked = {
    ...pending, runId: 101, observedAt: at(1), head: oldHead, status: 'completed', conclusion: 'failure',
    tested: previousTest, parents: [base, oldHead], tree: '2'.repeat(40),
  }
  const success = {
    ...pending, observedAt: at(5), status: 'completed', conclusion: 'success', mergeStateStatus: 'CLEAN',
  }
  return {
    repository, operation: 'merge', defaultBranch: 'main', topic, head,
    inspected: ['*', 'default', 'master', 'main', topic], hooks: [], pages: false, deploymentWorkflows: [],
    integrationsComplete: true, integrations: ['Amplify', 'Netlify', 'Travis CI'].map((name) => ({ name, state: 'inactive' })),
    branch: 'main', protection: {
      required_status_checks: { strict: true, checks: [{ context: 'Book checks', app_id: 15368 }] },
      required_pull_request_reviews: {
        required_approving_review_count: 0, bypass_pull_request_allowances: { users: [], teams: [], apps: [] },
      },
      enforce_admins: { enabled: true }, allow_force_pushes: { enabled: false }, allow_deletions: { enabled: false },
    },
    gh: { client: 'gh', authenticated: true, login: owner },
    intended: target, phase: 'complete',
    pull: {
      ...target, headRepository: repository, author: owner, isDraft: false, state: 'OPEN',
      autoMergeRequest: { enabledBy: owner, enabledAt: at(4), mergeMethod: 'MERGE' },
    },
    history: [blocked, pending, success],
    result: {
      ...target, state: 'MERGED', mergedAt: at(6), commit: merged, mainTip: merged, parents: [base, head], tree,
      automatic: true, timelineComplete: true,
      events: [
        { type: 'AutoMergeEnabledEvent', actor: owner, createdAt: at(4) },
        { type: 'MergedEvent', actor: owner, createdAt: at(6), commit: merged },
      ],
    },
    before: { host: 'book.example', observedAt: at(2), state: 'offline', confirmed: true },
    after: { host: 'book.example', observedAt: at(7), state: 'offline', confirmed: true },
  }
}

async function verifier() {
  // Until a PR history check exists, run the existing merge preflight.
  const path = existsSync('scripts/auto-merge.mjs') ? '../scripts/auto-merge.mjs' : '../scripts/protected-main.mjs'
  const checks = await import(/* @vite-ignore */ path)
  return checks.verifyAutoMerge ?? checks.verifyDeployment
}

test('only accepts owner gh enrolment of the intended ready PR under strict protection', async () => {
  const verify = await verifier()
  const state = evidence()
  expect(() => verify(state)).not.toThrow()
  for (const patch of [
    { isDraft: true }, { number: 43 }, { state: 'CLOSED' }, { author: 'dependabot[bot]' },
    { repository: 'another/book' }, { headRepository: 'another/book' }, { topic: 'unrelated' },
    { head: oldHead }, { base: oldHead }, { baseBranch: 'master' }, { autoMergeRequest: null },
    { autoMergeRequest: { ...state.pull.autoMergeRequest, enabledBy: 'some-app[bot]' } },
    { autoMergeRequest: { ...state.pull.autoMergeRequest, mergeMethod: 'SQUASH' } },
  ]) expect(() => verify({ ...state, pull: { ...state.pull, ...patch } })).toThrow()
  for (const patch of [{ authenticated: false }, { client: 'connector' }, { login: 'some-app[bot]' }]) {
    expect(() => verify({ ...state, gh: { ...state.gh, ...patch } })).toThrow()
  }
  expect(() => verify({ ...state, protection: null })).toThrow()
  expect(() => verify({ ...state, integrationsComplete: false })).toThrow()
})

test('keeps pending enrolment distinct and requires a fresh successful check after the blocked revision', async () => {
  const verify = await verifier()
  const state = evidence()
  const [blocked, pending, success] = state.history
  const waiting = { ...state, phase: 'pending', history: [blocked, pending], result: undefined, after: undefined }
  expect(verify(waiting)).toBe('pending')
  expect(() => verify({ ...waiting, phase: 'complete' })).toThrow()
  expect(() => verify({ ...state, phase: 'pending' })).toThrow()
  for (const history of [
    [], [pending, success], [blocked, pending], [blocked, success, pending],
    [{ ...blocked, conclusion: 'success' }, pending, success],
    [{ ...blocked, mergeStateStatus: 'CLEAN' }, pending, success],
    [{ ...blocked, number: 99 }, pending, success],
    [blocked, { ...pending, head: oldHead }, success],
    [blocked, pending, success, { ...pending, runId: 107, observedAt: at(6) }],
  ]) expect(() => verify({ ...state, history })).toThrow()
  for (const patch of [
    { head: oldHead }, { tested: previousTest }, { parents: [base, oldHead] }, { base: oldHead },
    { name: 'other' }, { appId: 1 }, { workflow: 'other' }, { event: 'push' }, { number: 43 },
    { status: 'in_progress' }, { observedAt: at(1) }, { runId: blocked.runId }, { attempt: 0 },
    ...['failure', 'cancelled', 'skipped', 'neutral', null].map((conclusion) => ({ conclusion })),
  ]) expect(() => verify({ ...state, history: [blocked, pending, { ...success, ...patch }] })).toThrow()
})

test('verifies the tested tree, final head and main merge parents without changing the live edition', async () => {
  const verify = await verifier()
  const state = evidence()
  expect(verify(state)).toBe('complete')
  for (const patch of [
    { state: 'OPEN' }, { number: 43 }, { head: oldHead }, { base: oldHead }, { baseBranch: 'master' },
    { commit: '' }, { mainTip: oldHead }, { parents: [head, base] }, { parents: [base, oldHead] },
    { tree: oldHead }, { mergedAt: at(3) },
  ]) expect(() => verify({ ...state, result: { ...state.result, ...patch } })).toThrow()
  for (const patch of [
    { host: 'other.example' }, { state: 'online' }, { state: 'unknown' }, { confirmed: false }, { observedAt: at(1) },
  ]) expect(() => verify({ ...state, after: { ...state.after, ...patch } })).toThrow()
  const online = { state: 'online', digest: '3'.repeat(64) }
  const before = { ...state.before, ...online }
  const after = { ...state.after, ...online }
  expect(verify({ ...state, before, after })).toBe('complete')
  expect(() => verify({ ...state, before, after: { ...after, digest: '4'.repeat(64) } })).toThrow()
})

test('refuses contradictory commit identities even if the main tip and timeline agree', async () => {
  const verify = await verifier()
  const state = evidence()
  const [blocked, pending, success] = state.history
  const result = { ...state.result, commit: blocked.tested, mainTip: blocked.tested }
  expect(() => verify({ ...state, result })).toThrow()
  const [enabled, mergedEvent] = state.result.events
  for (const commit of [blocked.tested, blocked.head, blocked.tree, pending.tree]) {
    const events = [enabled, { ...mergedEvent, commit }]
    expect(() => verify({ ...state, result: { ...result, commit, mainTip: commit, events } })).toThrow()
  }
  for (const bad of [{ tree: tested }, { tree: head }, { tested: tree }]) {
    const history = [blocked, { ...pending, ...bad }, { ...success, ...bad }]
    expect(() => verify({ ...state, history, result: { ...state.result, tree: history[2].tree } })).toThrow()
  }
})

test('requires uninterrupted owner auto-merge through the recorded merge event', async () => {
  const verify = await verifier()
  const state = evidence()
  const [enabled, mergedEvent] = state.result.events
  const disabled = { type: 'AutoMergeDisabledEvent', createdAt: at(5), actor: owner }
  for (const patch of [
    { automatic: false }, { automatic: undefined }, { timelineComplete: false }, { events: [] },
    { events: [enabled, disabled, mergedEvent] }, { events: [mergedEvent, enabled] },
    { events: [{ ...enabled, actor: 'someone' }, mergedEvent] },
    { events: [{ ...enabled, createdAt: at(7) }, mergedEvent] },
    { events: [enabled, { ...mergedEvent, createdAt: at(3) }] },
    { events: [enabled, { ...mergedEvent, commit: oldHead }] },
  ]) expect(() => verify({ ...state, result: { ...state.result, ...patch } })).toThrow()

  // A same-second completion and merge can be observed from the timeline later.
  state.history[2].pullState = 'MERGED'
  state.history[2].observedAt = state.result.mergedAt
  expect(verify(state)).toBe('complete')
})
