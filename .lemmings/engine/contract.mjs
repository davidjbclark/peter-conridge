import { digest, key, requireThat, words } from './files.mjs'

export const phases = ['requirements','design','tasks']
export function template(id, kind, tags, risk, source) {
  requireThat(['feature','bug','refactor','docs'].includes(kind), 'Expected feature, bug, refactor or docs')
  requireThat(['light','ordinary','high'].includes(risk) && (risk !== 'light' || kind === 'docs'), 'Light review is for editorial changes only')
  return {id,kind,risk,tags,source,requirements:{outcome:'',exclusions:[],questions:[],
    criteria:[{id:'AC1',given:'',when:'',then:'',effects:''}]},
    design:{owner:'',decision:'',failure:''},
    tasks:[{id:'T1',summary:'',criteria:['AC1'],check:'',tests:[]}]}
}

export function phaseHash(spec, phase) {
  const idx = phases.indexOf(phase)
  requireThat(idx >= 0, 'Unknown phase ' + phase)
  const {id,kind,risk,tags,source} = spec
  return digest([{id,kind,risk,tags,source},...phases.slice(0,idx+1).map(p => spec[p])])
}

function uniqueKeys(values) {
  requireThat(Array.isArray(values) && values.length > 0, 'Expected a non-empty list of identifiers')
  const keys = new Set(values.map(key))
  requireThat(keys.size === values.length,'Duplicate identifiers')
  return keys
}

export function validate(spec, through='tasks') {
  template(key(spec.id),spec.kind,spec.tags,spec.risk,spec.source)
  uniqueKeys(spec.tags)
  words(spec.source,'source issue or request')
  const r = spec.requirements
  words(r.outcome,'outcome')
  requireThat(Array.isArray(r.exclusions) && Array.isArray(r.questions) && !r.questions.length,'Resolve open decisions')
  const ids = uniqueKeys(r.criteria.map(ac=>ac.id))
  for (const ac of r.criteria) for (const f of ['given','when','then','effects']) words(ac[f],ac.id+'.'+f)
  if (through === 'requirements') return
  if (spec.kind === 'feature' || spec.risk === 'high') {
    for (const f of ['owner','decision','failure']) words(spec.design[f],'design.'+f)
  }
  if (through === 'design') return
  uniqueKeys(spec.tasks.map(t=>t.id))
  const covered = new Set()
  for (const task of spec.tasks) {
    words(task.summary,'task')
    for (const id of uniqueKeys(task.criteria)) {
      requireThat(ids.has(id),'Unknown criterion ' + id)
      covered.add(id)
    }
    if (spec.kind !== 'docs') {
      key(task.check)
      requireThat(Array.isArray(task.tests) && task.tests.length,'List focused test files')
    }
  }
  requireThat(covered.size === ids.size,'Unmapped criterion')
}

export function requireApprovals(run, spec, before) {
  if (spec.kind !== 'feature') return
  for (const phase of phases) {
    if (phase === before) break
    requireThat(run.approvals[phase]?.hash === phaseHash(spec,phase),'Missing or stale human approval for ' + phase)
  }
}

export function requireCoverage(ids, evidence) {
  for (const id of ids) words(evidence?.[id], 'evidence for ' + id)
}

export function reviewers(spec) {
  if (spec.risk === 'light') return []
  return spec.risk === 'high' ? ['tess','iris'] : ['tess']
}
