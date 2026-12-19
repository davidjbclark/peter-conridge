import { readFileSync } from 'node:fs'
import { repository } from './outgoing-history.mjs'
import { requireEvidence, revision, verifyDeployment, verifyProtection } from './protected-main.mjs'

const owner = repository.split('/')[0]
const positive = (n) => Number.isSafeInteger(n) && n > 0

function time(value) {
  requireEvidence(typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 19) === value.slice(0, 19),
  'Missing UTC observation')
  return Date.parse(value)
}

function samePull(item, target) {
  return item.repository === repository && item.number === target.number &&
    item.topic === target.topic && item.baseBranch === 'main' && item.base === target.base
}

function mergeParents(item) {
  return Array.isArray(item.parents) && item.parents.length === 2 &&
    item.parents[0] === item.base && item.parents[1] === item.head
}

function checkRun(run, target) {
  requireEvidence(samePull(run, target) && run.event === 'pull_request' &&
    run.workflow === '.github/workflows/book-checks.yml' && run.appId === 15368 &&
    run.name === 'Book checks' && positive(run.runId) && positive(run.attempt) &&
    revision(run.head) && run.head !== run.base && revision(run.tested) &&
    run.tested !== run.head && run.tested !== run.base && revision(run.tree) && mergeParents(run),
  'Wrong PR, check source or tested revision')
}

function verifyObjects(history, result) {
  const [blocked, pending] = history
  const commits = new Set([blocked.base, blocked.head, blocked.tested, pending.head, pending.tested])
  requireEvidence(commits.size === 5, 'Inconsistent blocked and corrected revisions')
  if (result) {
    // The final commit can match the successful test merge with the same
    // parents and tree. It cannot be the old test merge or an earlier head.
    requireEvidence(!commits.has(result.commit) || result.commit === pending.tested,
      'Final merge conflicts with an earlier revision')
    commits.add(result.commit)
  }
  requireEvidence(history.every((run) => !commits.has(run.tree)), 'Tree identified as a commit')
}

function verifyTimeline(result, enabled, merged) {
  // Keep every auto-merge change and merge event from enablement through
  // completion. A disable or re-enrolment invalidates this observation.
  requireEvidence(result.automatic === true && result.timelineComplete === true &&
    Array.isArray(result.events) && result.events.length === 2, 'Unverified automatic merge')
  const [start, finish] = result.events
  requireEvidence(start.type === 'AutoMergeEnabledEvent' && start.actor === owner &&
    time(start.createdAt) === enabled && finish.type === 'MergedEvent' && finish.actor === owner &&
    finish.commit === result.commit && time(finish.createdAt) === merged, 'Contradictory merge timeline')
}

function liveEdition(view) {
  requireEvidence(view.confirmed === true && typeof view.host === 'string' && view.host.trim() &&
    ((view.state === 'offline' && view.digest === undefined) ||
      (view.state === 'online' && typeof view.digest === 'string' && /^[a-f0-9]{64}$/.test(view.digest))),
  'Unverified public edition')
  return time(view.observedAt)
}

export function verifyAutoMerge(state) {
  verifyDeployment(state)
  verifyProtection(state)
  const { gh, intended, pull, history, phase, result, before, after } = state
  requireEvidence(state.operation === 'merge' && gh.client === 'gh' && gh.authenticated === true &&
    gh.login === owner && intended.repository === repository && positive(intended.number) &&
    intended.topic === state.topic && intended.head === state.head && intended.baseBranch === 'main' &&
    revision(intended.base) && intended.base !== intended.head, 'Unknown owner or target')

  // Keep the ready PR snapshot and enable event. GitHub can merge before the
  // operator has a chance to query an open PR with a successful check.
  const request = pull.autoMergeRequest
  requireEvidence(samePull(pull, intended) && pull.headRepository === repository &&
    pull.head === intended.head && pull.author === owner && pull.isDraft === false && pull.state === 'OPEN' &&
    request?.enabledBy === owner && request.mergeMethod === 'MERGE', 'Unverified enrolment')
  const enabled = time(request.enabledAt)
  requireEvidence(Array.isArray(history) && (phase === 'pending' && history.length === 2 ||
    phase === 'complete' && history.length === 3), 'Incomplete or superseded check history')
  const [blocked, pending, success] = history
  for (const run of history) checkRun(run, intended)
  verifyObjects(history, result)
  requireEvidence(blocked.pullState === 'OPEN' &&
    blocked.mergeStateStatus === 'BLOCKED' && blocked.status === 'completed' &&
    blocked.conclusion === 'failure' && blocked.runId !== pending.runId,
  'Missing blocked revision')
  const baseline = liveEdition(before)
  requireEvidence(pending.head === intended.head && pending.pullState === 'OPEN' &&
    pending.mergeStateStatus === 'BLOCKED' && ['queued', 'in_progress'].includes(pending.status) &&
    pending.conclusion === null && time(blocked.observedAt) < time(pending.observedAt) &&
    time(pending.observedAt) <= enabled && baseline <= enabled, 'Missing pending check at enrolment')

  if (phase === 'pending') {
    requireEvidence(result === undefined && after === undefined, 'Unexpected merge evidence')
    return 'pending'
  }

  // Use the Actions completion time, even if the result was retrieved later.
  const completed = time(success.observedAt)
  requireEvidence(success.status === 'completed' && success.conclusion === 'success' &&
    ['OPEN', 'MERGED'].includes(success.pullState) &&
    success.head === intended.head && success.runId === pending.runId && success.attempt === pending.attempt &&
    success.tested === pending.tested && success.tree === pending.tree && completed >= enabled,
  'Missing fresh successful check')
  const merged = time(result.mergedAt)
  verifyTimeline(result, enabled, merged)
  requireEvidence(samePull(result, intended) && result.head === intended.head && result.state === 'MERGED' &&
    revision(result.commit) && result.commit === result.mainTip && result.commit !== result.base &&
    result.commit !== result.head && mergeParents(result) && result.tree === success.tree && merged >= completed,
  'Unexpected merge on main')
  const rechecked = liveEdition(after)
  requireEvidence(rechecked >= merged && rechecked > baseline && after.host === before.host &&
    after.state === before.state && after.digest === before.digest, 'Public edition changed')
  return 'complete'
}

if (import.meta.main) {
  try {
    const phase = verifyAutoMerge(JSON.parse(readFileSync(process.argv[2], 'utf8')))
    console.log(`Auto-merge evidence: ${phase}`)
    if (phase === 'pending') process.exitCode = 2
  } catch {
    console.error('Hold. Auto-merge evidence is missing, stale or inconsistent.')
    process.exitCode = 1
  }
}
