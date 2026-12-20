import { readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { inspectOutgoing, isTopic, repository } from './outgoing-history.mjs'

export function requireEvidence(condition, message) {
  if (!condition) throw new Error(message)
}

export function revision(value) {
  return typeof value === 'string' && /^[0-9a-f]{40}$/.test(value) && !/^0+$/.test(value)
}

const publisher = {
  workflow: '.github/workflows/book-checks.yml', job: 'publish', event: 'push',
  repository, ref: 'refs/heads/main', protected: true, needs: 'gate', environment: 'production',
  worker: 'peter-conridge-reader', directory: 'site',
}

export function verifyDeployment(state) {
  const { operation, topic, defaultBranch, hooks, inspected, integrations } = state
  requireEvidence(state.repository === repository && isTopic(topic) && revision(state.head) &&
    ['push', 'rename', 'merge'].includes(operation) && ['master', 'main'].includes(defaultBranch) &&
    (operation !== 'rename' || defaultBranch === 'master') &&
    (operation !== 'merge' || defaultBranch === 'main'), 'Unknown operation or destination')
  requireEvidence(Array.isArray(inspected) && ['*', 'default', 'master', 'main', topic]
    .every((scope) => inspected.includes(scope)), 'Incomplete trigger coverage')
  requireEvidence(Array.isArray(hooks) && hooks.every((hook) => hook.active === false) &&
    state.pages === false && Array.isArray(state.deploymentWorkflows) &&
    (!state.deploymentWorkflows.length ||
      defaultBranch === 'main' && isDeepStrictEqual(state.deploymentWorkflows, [publisher])),
  'Potential deployment trigger')
  requireEvidence(state.integrationsComplete === true && Array.isArray(integrations) &&
    integrations.every(({ name, state }) => typeof name === 'string' && name.trim() &&
      ['inactive', 'disconnected', 'confirmed-inactive'].includes(state)) &&
    ['Amplify', 'Netlify', 'Travis CI'].every((app) => integrations.some(({ name }) => name === app)),
  'Unverified external integration')
}

function openPulls(snapshot, branch) {
  requireEvidence(snapshot.repository === repository && snapshot.viewerPermission === 'ADMIN' &&
    snapshot.visibility === 'PUBLIC' && snapshot.defaultBranch === branch &&
    snapshot.historyComplete === true && revision(snapshot.tip) && snapshot.trackingTip === snapshot.tip &&
    snapshot.pullsComplete === true && Array.isArray(snapshot.pulls), 'Incomplete repository snapshot')
  const pulls = new Map()
  for (const pull of snapshot.pulls) {
    requireEvidence(Number.isSafeInteger(pull.number) && pull.number > 0 && !pulls.has(pull.number) &&
      pull.state === 'OPEN' && revision(pull.headRefOid) && typeof pull.isDraft === 'boolean' &&
      typeof pull.baseRefName === 'string' && pull.baseRefName &&
      Object.hasOwn(pull, 'autoMergeRequest'), 'Incomplete pull request snapshot')
    pulls.set(pull.number, pull)
  }
  return pulls
}

export function verifyRename(before, after) {
  const previous = openPulls(before, 'master')
  const current = openPulls(after, 'main')
  requireEvidence(before.tip === after.tip, 'Default branch history changed')
  for (const [number, pull] of previous) {
    const baseRefName = pull.baseRefName === 'master' ? 'main' : pull.baseRefName
    requireEvidence(isDeepStrictEqual(current.get(number), { ...pull, baseRefName }),
      'Missing or changed pull request')
  }
}

function verifyBypassList(reviews, graph) {
  // A missing REST list is not proof of an empty list. Require an explicit
  // answer from the matching default branch rule, and check both if supplied.
  const hasRest = Object.hasOwn(reviews, 'bypass_pull_request_allowances')
  if (hasRest) {
    const bypass = reviews.bypass_pull_request_allowances
    requireEvidence(['users', 'teams', 'apps'].every((key) =>
      Array.isArray(bypass?.[key]) && !bypass[key].length), 'Missing or nonempty REST bypass list')
  }
  if (!hasRest || graph !== undefined) {
    const ref = graph?.defaultBranchRef
    const rule = ref?.branchProtectionRule
    const list = rule?.bypassPullRequestAllowances
    requireEvidence(graph?.nameWithOwner === repository && ref?.name === 'main' && rule?.pattern === 'main' &&
      list?.totalCount === 0 && Array.isArray(list.nodes) && list.nodes.length === 0 &&
      list.pageInfo?.hasNextPage === false, 'Missing or nonempty GraphQL bypass list')
  }
}

export function verifyProtection({ repository: repo, defaultBranch, branch, protection, graph }) {
  requireEvidence(repo === repository && defaultBranch === 'main' && branch === 'main' &&
    protection?.enforce_admins?.enabled === true && protection.allow_force_pushes?.enabled === false &&
    protection.allow_deletions?.enabled === false, 'Missing main protection')
  const status = protection.required_status_checks
  requireEvidence(status?.strict === true && Array.isArray(status.checks) && status.checks.some(
    (check) => check.context === 'Book checks' && check.app_id === 15368), 'Missing strict Actions check')
  const reviews = protection.required_pull_request_reviews
  requireEvidence(reviews?.required_approving_review_count === 0 && !reviews.require_code_owner_reviews &&
    !reviews.require_last_push_approval, 'Missing or unexpected PR review requirement')
  verifyBypassList(reviews, graph)
}

// Read operator evidence only. No remote operations and no raw evidence in logs.
if (import.meta.main) {
  try {
    const [mode, file] = process.argv.slice(2)
    const evidence = JSON.parse(readFileSync(file, 'utf8'))
    if (mode === 'deployment') {
      verifyDeployment(evidence)
      if (evidence.operation === 'push') {
        const { base, head, topic } = evidence
        console.log(JSON.stringify(inspectOutgoing(process.cwd(), { base, head, branch: topic })))
      }
    } else if (mode === 'rename') verifyRename(evidence.before, evidence.after)
    else if (mode === 'protection') verifyProtection(evidence)
    else throw new Error('Unknown check')
    console.log('Supplied evidence passed. No remote changes made.')
  } catch {
    console.error('Hold the operation. Review the complete repository and deployment evidence.')
    process.exitCode = 1
  }
}
