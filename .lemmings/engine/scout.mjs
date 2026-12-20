import fs from 'node:fs'
import { spawnSync } from 'node:child_process'
import { git, local, locked, read, requireThat, revision, save } from './files.mjs'
import { github, origin } from './scout-github.mjs'
import { assess, brief, focuses } from './scout-review.mjs'

const file=name=>local('.lemmings/local/scout/'+name+'.json')
const stopped=()=>fs.existsSync(local('.lemmings/STOP'))

// Local calendar dates make the autumn clock change one slot, even if it occurs twice.
export function due(config,now) {
  const {timeZone,maxIssues,schedule,windowMinutes}=config
  requireThat(typeof timeZone==='string' && timeZone,'Set Scout timeZone')
  requireThat(Number.isInteger(maxIssues) && maxIssues>=1 && maxIssues<=5,'Set maxIssues to 1..5')
  requireThat(Number.isInteger(windowMinutes) && windowMinutes>=1 && windowMinutes<=1440,'Set windowMinutes to 1..1440')
  requireThat(Array.isArray(schedule),'Expected Scout schedule')
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone,weekday:'short',year:'numeric',month:'2-digit',
    day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now)
  const {weekday,year,month,day,hour,minute}=Object.fromEntries(parts.map(p=>[p.type,p.value]))
  const date=[year,month,day].join('-')
  const times=new Set()
  let slot=null
  for (const {days,at,focus} of schedule) {
    requireThat(Array.isArray(days) && days.length && days.every(d=>['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].includes(d)),'Invalid Scout days')
    requireThat(typeof at==='string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(at)
      && typeof focus==='string' && Object.hasOwn(focuses,focus),'Invalid Scout time or focus')
    const [h,m]=at.split(':').map(Number)
    for (const d of days) {
      requireThat(!times.has(d+at),'Duplicate Scout time on '+d)
      times.add(d+at)
    }
    const elapsed=(Number(hour)-h)*60+Number(minute)-m
    if (days.includes(weekday) && elapsed>=0 && elapsed<windowMinutes && (!slot || slot.at<at)) {
      slot={date,at,focus}
    }
  }
  return slot
}

function options(args) {
  const split=args.indexOf('--')
  const flags=split<0?[...args]:args.slice(0,split)
  const worker=split<0?[]:args.slice(split+1)
  const action=flags.shift()
  requireThat(['status','sync','brief','run','tick','watch'].includes(action),'Use scout status, sync, brief, run, tick or watch')
  const scheduled=action==='tick' || action==='watch'
  const active=scheduled || action==='run'
  const focus=action==='brief' || action==='run'?flags.shift():undefined
  if (action==='brief' || action==='run') requireThat(Object.hasOwn(focuses,focus),'Choose '+Object.keys(focuses).join(', '))
  let publish,report
  while (flags.length) {
    const name=flags.shift(), value=flags.shift()
    if (active && name==='--publish' && value && !publish) publish=value
    else if (action==='run' && name==='--report' && value && !report) report=value
    else throw new Error('Unexpected Scout argument: '+name)
  }
  requireThat(active ? (report?split<0:!!worker[0]) : split<0,'Supply either -- executable args or a manual --report FILE')
  return {action,scheduled,focus,publish,report,worker}
}

function invoke(context,[cmd,...args]) {
  const env={...process.env}
  for (const name of Object.keys(env)) if (/^(GH|GITHUB)(_ENTERPRISE)?_TOKEN$/i.test(name)) delete env[name]
  const result=spawnSync(cmd,args,{env,shell:false,encoding:'utf8',input:JSON.stringify(context),timeout:900000,maxBuffer:1024*1024})
  requireThat(result.status===0,result.error?.message || 'Scout worker failed or timed out')
  return JSON.parse(result.stdout)
}

function clean() {
  requireThat(!git('rev-parse','--show-prefix').trim() && !git('status','--porcelain'),'Scout reviews need a clean Git root')
  const head=revision()
  requireThat(head!=='unborn','Commit the reviewed project before running Scout')
  return head
}

function run(opts,{now=new Date(),api=github(),review=invoke}) {
  const config=read(local('.lemmings/scout.json'))
  const slot=due(config,now)
  if (opts.action==='status') return {config,slot,stopped:stopped()}
  if (stopped()) return {reason:'stop file'}
  if (opts.scheduled && !slot) return {reason:'not due'}
  return locked(()=>{
    const repo=origin()
    if (opts.publish) requireThat(opts.publish===repo,'--publish OWNER/REPO must match origin exactly')
    const focus=opts.scheduled?slot.focus:opts.focus
    if (opts.scheduled) {
      const path=file('slots')
      const slots=fs.existsSync(path)?read(path):[]
      const id=[repo,slot.date,slot.at].join(' ')
      if (slots.includes(id)) return {reason:'slot already claimed'}
      // Claim before any side effect. A failed job needs explicit inspection and retry.
      save(path,[...slots.slice(-99),id])
    }
    function sync() {
      const {existing,...history}=api.snapshot(repo)
      save(file('feedback'),history)
      return {...history,existing}
    }
    if (opts.action==='sync') {
      const {existing,...history}=sync()
      return history
    }
    const head=clean()
    let snapshot=sync()
    if (opts.publish) requireThat(head===snapshot.head,'Update to the GitHub default branch before publishing')
    const context=brief(snapshot,focus,head,config.maxIssues)
    if (opts.action==='brief') return context
    const report=opts.report?read(local(opts.report)):review(context,opts.worker)
    if (opts.publish && report?.findings?.length) {
      requireThat(!stopped(),'Review stopped')
      const viewer=snapshot.viewer
      snapshot=sync()
      requireThat(head===snapshot.head && viewer===snapshot.viewer,'GitHub default branch or account changed')
    }
    requireThat(!stopped() && clean()===head && origin()===repo,'Review stopped or repository changed')
    const result={repo,revision:head,focus,mode:opts.publish?'publish':'preview',...assess(report,context,snapshot),created:[]}
    save(file('report'),report)
    save(file('last'),result)
    for (const issue of opts.publish?result.proposals:[]) {
      requireThat(!stopped(),'Scout stopped before publication')
      result.created.push(api.create(repo,issue))
      save(file('last'),result)
    }
    return result
  })
}

export function scout(args,deps={}) {
  const opts=options(args)
  if (opts.action!=='watch') return run(opts,deps)
  function tick() {
    const result=run(opts,deps)
    if (!result.reason) console.log(JSON.stringify(result))
  }
  const poll=()=>{
    try { tick() }
    catch(error) { console.error('Scout: '+error.message) }
  }
  const repo=origin()
  requireThat(!opts.publish || opts.publish===repo,'--publish OWNER/REPO must match origin exactly')
  console.error('Scout watching '+repo+' in '+(opts.publish?'publish':'preview')+' mode. Press Ctrl+C to stop.')
  poll()
  setInterval(poll,60000)
}
