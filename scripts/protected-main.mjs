import { readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { inspectOutgoing, isTopic, repository } from './outgoing-history.mjs'

export function requireEvidence(condition, message) {
  if (!condition) throw new Error(message)
}

export function revision(value) {
  return typeof value === 'string' && /^[0-9a-f]{40}$/.test(value) && !/^0+$/.test(value)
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
    !state.deploymentWorkflows.length, 'Potential deployment trigger')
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

export function verifyProtection({ repository: repo, defaultBranch, branch, protection }) {
  requireEvidence(repo === repository && defaultBranch === 'main' && branch === 'main' &&
    protection?.enforce_admins?.enabled === true && protection.allow_force_pushes?.enabled === false &&
    protection.allow_deletions?.enabled === false, 'Missing main protection')
  const status = protection.required_status_checks
  requireEvidence(status?.strict === true && Array.isArray(status.checks) && status.checks.some(
    (check) => check.context === 'Book checks' && check.app_id === 15368), 'Missing strict Actions check')
  const reviews = protection.required_pull_request_reviews
  const bypass = reviews?.bypass_pull_request_allowances
  requireEvidence(reviews?.required_approving_review_count === 0 && !reviews.require_code_owner_reviews &&
    !reviews.require_last_push_approval && ['users', 'teams', 'apps'].every((key) =>
      Array.isArray(bypass?.[key]) && !bypass[key].length), 'Missing PR rule or unexpected review bypass')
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
