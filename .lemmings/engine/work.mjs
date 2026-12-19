import fs from 'node:fs'
import { key, filesHash, fingerprint, local, read, requireThat, words, revision, save, digest } from './files.mjs'
import { phases, phaseHash, requireApprovals, requireCoverage, reviewers, template, validate } from './contract.mjs'
import { memory, reflect, retire } from './learning.mjs'
import { check, config, verify } from './checks.mjs'

function paths(id) {
  const folder = 'specs/' + key(id) + '/'
  return { spec:local(folder+'spec.json'), record:local(folder+'record.json'), stop:local(folder+'STOP') }
}

export function create([id,kind='feature',labels='general',risk='ordinary'], source='') {
  const pathsForCase = paths(id)
  requireThat(!fs.existsSync(pathsForCase.spec) && !fs.existsSync(pathsForCase.record),'Case already exists')
  const spec = template(id,kind,labels.split(',').map(key),risk,source)
  save(pathsForCase.spec,spec)
  save(pathsForCase.record,{id,stage:'planning',approvals:{},planReviews:{},done:[],history:[],lessons:[],budget:0,rounds:{}})
  return brief(id)
}

export function brief(id) {
  const file = paths(id)
  const spec = read(file.spec)
  const run = read(file.record)
  const hash = fingerprint()
  return {id,stage:run.stage, stopped:fs.existsSync(file.stop) || fs.existsSync(local('.lemmings/STOP')),fingerprint:hash,
    stale:!!((run.final && run.final.fingerprint !== hash) || (run.active?.green && run.active.green.fingerprint !== hash)),
    approvals:phases.filter(p=>run.approvals[p]?.hash===phaseHash(spec,p)),
    reviewers:reviewers(spec),budget:run.budget,active:run.active,
    next:spec.tasks.find(t=>!run.done.some(d=>d.task===t.id)),spec,lessons:memory(spec.tags),
    last:run.history.at(-1)}
}

export function act(command,[id,value,extra]) {
  const file = paths(id)
  const run = read(file.record)
  const spec = read(file.spec)
  requireThat(id === run.id && id === spec.id,'Case identity changed')
  const at = new Date().toISOString()
  const log = data => run.history.push({at,command,...data})
  const stage = (...allowed) => requireThat(allowed.includes(run.stage), 'Cannot '+command+' during '+run.stage)
  const active = run.active
  const task = spec.tasks.find(t=>t.id===active?.task)
  const assertCurrent = result => requireThat(result?.fingerprint === fingerprint(),'Stale evidence. Recheck the current tree.')
  const halt = fs.existsSync(file.stop) || fs.existsSync(local('.lemmings/STOP'))
  requireThat(!halt || command==='note','STOP requested')
  const contract = phaseHash(spec,'tasks')
  if (command === 'note') {
    log({note:words(value,'progress note')})
    save(file.record,run)
    return {stage:run.stage}
  }
  if (command === 'retire') {
    stage('complete')
    retire(run,value,extra,at)
    log({key:value,reason:extra})
  } else if (command === 'amend') {
    requireThat(run.stage !== 'complete' && run.contract && contract !== run.contract,'Change the open case contract first')
    log({reason:words(value,'reason'),previous:run.contract,done:run.done,active,final:run.final})
    Object.assign(run,{stage:'planning',done:[],active:null,final:null,contract:null,budget:0})
  } else if (command === 'approve' || command === 'plan-review') {
    stage('planning')
    const hash = phaseHash(spec,value)
    validate(spec,value)
    requireApprovals(run,spec,value)
    const entry = {at,hash,phase:value,by:words(extra,'decision reference')}
    if (command==='plan-review') run.planReviews[value] = entry
    else {
      if (value !== 'requirements') requireThat(run.planReviews[value]?.hash === hash,'Tess must pass this phase first')
      run.approvals[value] = entry
    }
    log(entry)
  } else {
    stage('planning','red','release','green','review','convergence','retrospective','rework')
    validate(spec)
    requireApprovals(run,spec)
    requireThat(!run.contract || contract===run.contract,'Contract changed. Replan using amend.')
    const learning = memory(spec.tags)
    const countRetry = taskId => {
      const n = (run.rounds[taskId] ?? 0) + 1
      requireThat(n<=2,'Correction budget spent. Record a human decision with extend.')
      run.rounds[taskId] = n
    }
    switch(command) {
      case 'extend':
        stage('rework','red','release','green','review')
        requireThat(run.rounds[task.id]===2,'Extend only after two corrections')
        log({task:task.id,decision:words(value,'human decision')})
        run.rounds[task.id] = 1
        break
      case 'batch': {
        stage('planning')
        const n = Number(value)
        requireThat(spec.kind==='feature' && Number.isSafeInteger(n) && n>0,'Batch needs a positive feature task limit')
        log({limit:n,authorisation:words(extra,'human authorisation')})
        run.budget = n
        run.contract = contract
        break
      }
      case 'start': {
        stage('planning')
        const next = spec.tasks.find(t=>!run.done.some(d=>d.task===t.id))
        requireThat(next,'No pending task')
        run.contract = contract
        const batch = run.budget>0
        if (batch) run.budget--
        run.active = {task:next.id,baseline:fingerprint(),beforeRed:fingerprint(next.tests),checks:digest(config()),
          revision:revision(),
          batch,preflight:words(value,'proposed counterexample and preflight result'),
          lessons:learning, reviews:{}}
        run.stage = spec.kind==='docs' ? 'green' : 'red'
        log({task:next.id,batch,lessons:learning.map(e=>e.key)})
        break
      }
      case 'red': {
        stage('red')
        const expected = words(value,'expected assertion and actual failure or refactor baseline')
        requireThat(active.beforeRed===fingerprint(task.tests),'Only declared tests may change before red')
        const evidence = check(config(),task.check,spec.kind!=='refactor')
        active.red = {...evidence,expected,tests:filesHash(task.tests)}
        run.stage = active.batch || spec.kind==='refactor' ? 'green' : 'release'
        log({task:task.id,red:active.red})
        break
      }
      case 'release':
        stage('release')
        assertCurrent(active.red)
        log({task:task.id,decision:words(value,'human test acceptance')})
        run.stage = 'green'
        break
      case 'green':
        stage('green','review')
        requireThat(active.checks===digest(config()),'Restoring or replanning the changed check registry is required')
        if (spec.kind!=='docs') {
          requireThat(filesHash(task.tests)===active.red.tests,'Test inputs changed since red. Reproduce again.')
          requireThat(digest(config().checks[task.check].argv)===digest(active.red.argv),'Focused command changed')
          active.green = check(config(),task.check)
        } else active.green = {fingerprint:fingerprint(),note:words(value,'editorial check')}
        active.reviews = {}
        run.stage = 'review'
        log({task:task.id,green:active.green})
        break
      case 'review': {
        stage('review')
        const report = read(value)
        assertCurrent(active.green)
        assertCurrent(report)
        const {reviewer,session,verdict} = report
        requireThat(reviewers(spec).includes(reviewer),'Unexpected reviewer')
        words(session,'independent review session')
        requireThat(!Object.values(active.reviews).some(r=>r.session===session),'Use a separate review session')
        requireThat(['PASS','FAIL','BLOCKED'].includes(verdict),'Invalid review verdict')
        words(report.observation,'independent observation')
        if (verdict==='PASS') {
          requireCoverage(task.criteria,report.evidence)
          active.reviews[reviewer] = report
        } else {
          active.reviews = {}
          if (verdict==='FAIL') run.stage = 'rework'
        }
        log({task:task.id,report})
        break
      }
      case 'retry': {
        stage('red','release','green','review','rework')
        countRetry(task.id)
        log({previous:active,reason:words(value,'reproduction or changed inputs')})
        run.active = {task:task.id,batch:active.batch,baseline:fingerprint(),beforeRed:fingerprint(task.tests),
          revision:active.revision,checks:active.checks,lessons:learning,reviews:{}}
        run.stage = spec.kind==='docs' ? 'green' : 'red'
        break
      }
      case 'finish': {
        stage('review')
        assertCurrent(active.green)
        for (const person of reviewers(spec)) {
          requireThat(active.reviews[person],'Missing independent review from '+person)
          assertCurrent(active.reviews[person])
        }
        const result = verify()
        assertCurrent(active.green)
        requireThat(!fs.existsSync(file.stop) && !fs.existsSync(local('.lemmings/STOP')),'STOP requested')
        run.done.push({...active,verified:result})
        log({task:task.id,fingerprint:result.fingerprint})
        run.active = null
        run.stage = run.done.length===spec.tasks.length ? 'convergence' : 'planning'
        break
      }
      case 'converge': {
        stage('convergence','retrospective')
        const report = read(value)
        assertCurrent(report)
        words(report.observation,'whole-feature observation')
        if (report.verdict==='FAIL') {
          const rejected = run.done.find(d=>d.task===report.task)
          requireThat(rejected,'Name the task to reopen')
          run.done = run.done.filter(d=>d!==rejected)
          run.active = rejected
          run.stage = 'rework'
          run.final = null
          log({gap:report})
          break
        }
        requireThat(report.verdict==='PASS','Outstanding convergence gap')
        requireCoverage(spec.requirements.criteria.map(c=>c.id),report.evidence)
        requireCoverage([...new Set([...learning,...run.done.flatMap(d=>d.lessons)].map(e=>e.key))],report.applied)
        if (spec.risk!=='light') {
          const session = words(report.session,'independent final session')
          requireThat(!run.done.some(d=>Object.values(d.reviews).some(r=>r.session===session)),
            'Use a fresh session for final convergence')
        }
        assertCurrent(run.done.at(-1)?.verified)
        run.final = {...report,lessonSet:digest(learning)}
        log({final:run.final})
        run.stage = 'retrospective'
        break
      }
      case 'retro':
        stage('retrospective')
        assertCurrent(run.final)
        requireThat(run.final.lessonSet===digest(learning),'Lessons changed. Reconcile again.')
        reflect(run,spec,read(value),at)
        log({retro:run.retro})
        run.stage='complete'
        run.budget=0
        break
      default: throw new Error('Unknown action ' + command)
    }
  }
  save(file.record,run)
  return {id,stage:run.stage,budget:run.budget,task:run.active?.task,lessons:command==='start'?run.active.lessons:undefined,
    fingerprint:run.active?.green?.fingerprint ?? run.final?.fingerprint}
}
