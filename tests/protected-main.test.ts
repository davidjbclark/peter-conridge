import { execFileSync } from 'node:child_process'
import { mkdtempDisposableSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const repository = 'davidjbclark/peter-conridge'
const sha = 'a'.repeat(40)
const other = 'b'.repeat(40)
const topic = 'book-topic'

async function checks() {
  const path = '../scripts/protected-main.mjs'
  return import(/* @vite-ignore */ path)
}

test('holds pushes, renames and merges until all deployment triggers are accounted for', async () => {
  const { verifyDeployment } = await checks()
  const safe = {
    repository, operation: 'push', topic, defaultBranch: 'master', head: sha,
    inspected: ['*', 'default', 'master', 'main', topic],
    hooks: [{ active: false, events: ['push'], lastStatus: 400 }],
    pages: false, deploymentWorkflows: [], integrationsComplete: true,
    integrations: [
      { name: 'Amplify', state: 'disconnected' },
      { name: 'Netlify', state: 'confirmed-inactive' },
      { name: 'Travis CI', state: 'inactive' },
    ],
  }
  for (const operation of ['push', 'rename', 'merge']) {
    const current = { ...safe, operation, defaultBranch: operation === 'merge' ? 'main' : 'master' }
    expect(() => verifyDeployment(current)).not.toThrow()
    for (const name of safe.inspected) {
      const inspected = safe.inspected.filter((scope) => scope !== name)
      expect(() => verifyDeployment({ ...current, inspected })).toThrow()
    }
    for (const patch of [
      { repository: 'example/unknown' }, { topic: '' }, { topic: 'main' }, { head: '' },
      { hooks: [{ active: true, events: ['push'], lastStatus: 400 }] },
      { hooks: [{ active: true, events: ['*'] }] }, { hooks: undefined },
      { pages: true }, { deploymentWorkflows: ['publish'] }, { integrationsComplete: false },
      { integrations: undefined }, { integrations: [{ name: 'Netlify', state: 'unknown' }] },
      { integrations: [{ name: 'Travis CI', state: 'active' }] },
    ]) expect(() => verifyDeployment({ ...current, ...patch })).toThrow()
  }

  const publish = {
    workflow: '.github/workflows/book-checks.yml', job: 'publish', event: 'push',
    repository, ref: 'refs/heads/main', protected: true, needs: 'gate', environment: 'production',
    worker: 'peter-conridge-reader', directory: 'site',
  }
  const release = { ...safe, defaultBranch: 'main', deploymentWorkflows: [publish] }
  expect(() => verifyDeployment(release)).not.toThrow()
  expect(() => verifyDeployment({ ...release, operation: 'merge' })).not.toThrow()
  expect(() => verifyDeployment({ ...release, defaultBranch: 'master' })).toThrow()
  for (const patch of [
    { workflow: '.github/workflows/other.yml' }, { job: 'preview' }, { event: 'pull_request' },
    { repository: 'another/reader' }, { ref: 'refs/heads/topic' }, { protected: false }, { needs: '' },
    { environment: 'preview' }, { worker: 'another' }, { directory: 'build/preview' }, { extra: true },
  ]) expect(() => verifyDeployment({ ...release, deploymentWorkflows: [{ ...publish, ...patch }] })).toThrow()
  for (const deploymentWorkflows of [[publish, publish], [publish, 'unknown'], [publish.workflow]]) {
    expect(() => verifyDeployment({ ...release, deploymentWorkflows })).toThrow()
  }
})

test('preserves the default tip, admin access and every open PR through the rename', async () => {
  const { verifyRename } = await checks()
  const snapshot = (branch: string) => ({
    repository, viewerPermission: 'ADMIN', visibility: 'PUBLIC', defaultBranch: branch,
    tip: sha, trackingTip: sha, historyComplete: true, pullsComplete: true,
    pulls: [2, 3, 4, 5, 6, 7].map((number) => ({
      number, state: 'OPEN', baseRefName: number === 7 ? 'unrelated' : branch,
      headRefOid: other, isDraft: false, autoMergeRequest: null,
    })),
  })
  const before = snapshot('master')
  const after = snapshot('main')
  expect(() => verifyRename(before, after)).not.toThrow()
  using dir = mkdtempDisposableSync(join(tmpdir(), 'rename-'))
  const file = join(dir.path, 'branches.json')
  const check = () => execFileSync(process.execPath, ['scripts/protected-main.mjs', 'rename', file], { stdio: 'pipe' })
  writeFileSync(file, JSON.stringify({ before, after }))
  expect(check).not.toThrow()
  writeFileSync(file, JSON.stringify({ before, after: { ...after, pulls: [] } }))
  expect(check).toThrow()
  for (const patch of [
    { defaultBranch: 'master' }, { trackingTip: other }, { tip: other }, { historyComplete: false },
    { pullsComplete: false }, { viewerPermission: 'READ' }, { visibility: 'PRIVATE' },
    { repository: 'example/another' }, { pulls: after.pulls.slice(1) },
  ]) expect(() => verifyRename(before, { ...after, ...patch })).toThrow()
  for (const patch of [
    { state: 'CLOSED' }, { baseRefName: 'master' }, { headRefOid: sha },
    { autoMergeRequest: { mergeMethod: 'MERGE' } }, { isDraft: true },
  ]) {
    const pulls = [{ ...after.pulls[0], ...patch }, ...after.pulls.slice(1)]
    expect(() => verifyRename(before, { ...after, pulls })).toThrow()
  }
  expect(() => verifyRename({ ...before, pullsComplete: false }, after)).toThrow()
})

test('requires strict GitHub Actions Book checks on main with no direct or administrative bypass', async () => {
  const { verifyProtection } = await checks()
  const status = { strict: true, checks: [{ context: 'Book checks', app_id: 15368 }] }
  const bypass = { users: [], teams: [], apps: [] }
  const reviews = { required_approving_review_count: 0, bypass_pull_request_allowances: bypass }
  const protection = {
    required_status_checks: status, required_pull_request_reviews: reviews,
    enforce_admins: { enabled: true }, allow_force_pushes: { enabled: false },
    allow_deletions: { enabled: false },
  }
  const state = { repository, defaultBranch: 'main', branch: 'main', protection }
  expect(() => verifyProtection(state)).not.toThrow()
  // GitHub can omit the bypass list from REST even when GraphQL reports it.
  const rest = { ...protection, required_pull_request_reviews: { required_approving_review_count: 0 } }
  const allowances = { totalCount: 0, nodes: [], pageInfo: { hasNextPage: false } }
  const rule = { pattern: 'main', bypassPullRequestAllowances: allowances }
  const ref = { name: 'main', branchProtectionRule: rule }
  const graph = { nameWithOwner: repository, defaultBranchRef: ref }
  const combined = { ...state, protection: rest, graph }
  expect(() => verifyProtection(combined)).not.toThrow()
  expect(() => verifyProtection({ ...state, protection: rest })).toThrow()
  for (const invalid of [
    { ...graph, nameWithOwner: 'other/project' },
    { ...graph, defaultBranchRef: { ...ref, name: 'master' } },
    { ...graph, defaultBranchRef: { ...ref, branchProtectionRule: { ...rule, pattern: 'other' } } },
    ...[undefined, {}, { ...allowances, totalCount: 1 }, { ...allowances, nodes: [{}] },
      { ...allowances, pageInfo: { hasNextPage: true } }].map((value) => ({
      ...graph, defaultBranchRef: { ...ref, branchProtectionRule: { ...rule, bypassPullRequestAllowances: value } },
    })),
  ]) {
    expect(() => verifyProtection({ ...combined, graph: invalid })).toThrow()
    expect(() => verifyProtection({ ...state, graph: invalid })).toThrow()
  }
  for (const value of [null, {}, { ...bypass, apps: [{}] }]) {
    const conflict = { ...reviews, bypass_pull_request_allowances: value }
    expect(() => verifyProtection({ ...combined, protection: { ...protection, required_pull_request_reviews: conflict } })).toThrow()
  }
  for (const patch of [{ defaultBranch: 'master' }, { branch: 'master' }, { protection: null }]) {
    expect(() => verifyProtection({ ...state, ...patch })).toThrow()
  }
  for (const patch of [
    { required_status_checks: null }, { required_status_checks: { ...status, strict: false } },
    { required_status_checks: { strict: true, checks: [] } },
    { required_status_checks: { strict: true, checks: [{ context: 'Book checks', app_id: -1 }] } },
    { required_status_checks: { strict: true, checks: [{ context: 'optional', app_id: 15368 }] } },
    { required_pull_request_reviews: null },
    { required_pull_request_reviews: { ...reviews, required_approving_review_count: 1 } },
    { enforce_admins: { enabled: false } }, { allow_force_pushes: { enabled: true } },
    { allow_deletions: { enabled: true } }, { allow_deletions: undefined },
    ...Object.keys(bypass).map((key) => ({
      required_pull_request_reviews: { ...reviews, bypass_pull_request_allowances: { ...bypass, [key]: [{}] } },
    })),
  ]) expect(() => verifyProtection({ ...state, protection: { ...protection, ...patch } })).toThrow()
})
