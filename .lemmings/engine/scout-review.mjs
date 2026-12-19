import fs from 'node:fs'
import { git, local, requireThat, words } from './files.mjs'
import { memory } from './learning.mjs'

export const focuses = {
  architecture:'Trace a dependency or boundary against documented ownership and permitted directions.',
  tests:'Find an observable incorrect result the current assertions would still accept.',
  conventions:'Compare a maintenance hazard to an explicit local convention and explain its cost.',
  specs:'Check delivered behaviour against an approved acceptance example, including side effects.',
  recurrence:'Look for repeated defects, missed retrospective guards and avoidable technical debt.'
}

export function brief(snapshot,focus,revision,maxIssues) {
  const {repo,feedback,existing}=snapshot
  const role=fs.readFileSync(local('.lemmings/roles/scout.md'),'utf8')
  const protocol=fs.readFileSync(local('.lemmings/practices/scout.md'),'utf8').split('## Operating Scout')[0]
  return {role,protocol,repo,revision,focus,assignment:focuses[focus],maxIssues,
    feedback:feedback.slice(0,80),lessons:memory().slice(-20),recentWork:existing.slice(0,150)}
}

function prose(value,label,max=700) {
  const s=words(value,label)
  requireThat(s.length<=max && !/[\x00-\x1f<>@]|(?:https?:\/\/)|!\[/.test(s),'Unsafe or long '+label)
  return s
}

function validate(item) {
  const {rule,path,line,evidence,respondsTo}=item
  requireThat(typeof rule==='string' && /^[a-z][a-z0-9-]{0,63}$/.test(rule),'Use a stable lowercase rule slug')
  requireThat(typeof path==='string' && path.length<=300 && /^[\p{L}\p{N}_. /-]+$/u.test(path) && path===path.trim()
    && !/(^|\/)\.env(\.|$)|\.(pem|key|pfx)$/i.test(path),'Invalid source path')
  requireThat(Number.isSafeInteger(line) && line>0,'Expected a positive source line')
  const target=local(path)
  requireThat(git('ls-files','-z','--',':(literal)'+path)===path+'\0','Evidence must be a tracked file')
  const source=fs.readFileSync(target,'utf8').split(/\r?\n/)[line-1]
  requireThat(source?.trim()===words(evidence,'source evidence'),'Source evidence does not match '+path+'#L'+line)
  const result={rule,path,line,title:prose(item.title,'title',140)}
  for (const field of ['basis','impact','reproduce','acceptance']) result[field]=prose(item[field],field)
  if (respondsTo!==undefined) {
    requireThat(Number.isSafeInteger(respondsTo) && respondsTo>0,'Expected an issue number')
    result.respondsTo=respondsTo
    result.distinction=prose(item.distinction,'distinction')
  }
  return result
}

function similar(a,b) {
  const tokens=s=>new Set(s.toLowerCase().match(/[\p{L}\p{N}]+/gu))
  const left=tokens(a), right=tokens(b)
  const overlap=[...left].filter(x=>right.has(x)).length
  return overlap>=0.8*new Set([...left,...right]).size
}

function proposal(item,repo,revision) {
  const {rule,path,line,title,basis,impact,reproduce,acceptance,respondsTo,distinction}=item
  const link='https://github.com/'+repo+'/blob/'+revision+'/'+path.split('/').map(encodeURIComponent).join('/')+'#L'+line
  const body=['Scout found a reproducible gap in [the reviewed source]('+link+').',
    '### Expected behaviour',basis,'### Observed impact',impact,'### Reproduction',reproduce,
    '### Acceptance check',acceptance,respondsTo && 'Compared with #'+respondsTo+' — '+distinction,
    '<!-- lemmings:scout:v1 '+JSON.stringify({rule,path,revision})+' -->'].filter(Boolean).join('\n\n')
  return {title,body}
}

// Recompute each decision from current issue state. Reopened issues never earn a second vote.
export function assess(report,context,snapshot) {
  const {repo,revision,focus,maxIssues}=context
  requireThat(report?.revision===revision && report.focus===focus,'Stale or mismatched Scout report')
  requireThat(Array.isArray(report.findings) && report.findings.length<=20,'Expected at most 20 findings')
  const findings=report.findings.map(validate)
  const suppressed=[], proposals=[], seen=new Set()
  const {feedback,existing}=snapshot
  const useful=x=>['accepted','resolved'].includes(x.outcome)
  const priority=item=>feedback.some(x=>x.rule===item.rule && useful(x))?1:0
  for (const item of findings.sort((a,b)=>priority(b)-priority(a))) {
    const {rule,path,title,respondsTo}=item
    const key=rule+':'+path
    const history=feedback.filter(x=>x.rule===rule)
    const same=history.filter(x=>x.path===path)
    const prior=same.find(x=>x.outcome!=='resolved') || same.sort((a,b)=>b.number-a.number)[0]
    const rejected=history.find(x=>x.outcome==='rejected')
    const regression=prior?.outcome==='resolved' && respondsTo===prior.number && prior.revision!==revision
    const match=existing.find(x=>!(regression && same.some(y=>x.number===y.number)) && similar(title,x.title))
    let reason
    if (prior && !regression) reason=prior.outcome+' #'+prior.number
    else if (!prior && rejected && respondsTo!==rejected.number) reason='Address rejection #'+rejected.number
    else if (respondsTo && !history.some(x=>x.number===respondsTo)) reason='Unknown earlier decision'
    else if (match) reason=match.kind+' #'+match.number
    else if (seen.has(key) || proposals.some(x=>similar(x.title,title))) reason='Repeated proposal'
    else if (proposals.length>=maxIssues) reason='Issue limit'
    if (reason) suppressed.push({title,reason})
    else {
      seen.add(key)
      proposals.push(proposal(item,repo,revision))
    }
  }
  return {proposals,suppressed}
}
