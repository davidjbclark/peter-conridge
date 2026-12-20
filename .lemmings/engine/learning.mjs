import fs from 'node:fs'
import { filesHash, git, key, local, read, requireThat, words } from './files.mjs'

export function cases() {
  const root = local('specs')
  if (!fs.existsSync(root)) return []
  return fs.readdirSync(root).filter(id => /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(id)
    && fs.existsSync(local('specs/' + id + '/record.json'))).map(id => read(local('specs/' + id + '/record.json')))
}

// Each closed case is its own source of learning. There is no separate index to drift.
export function memory(tags = []) {
  const latest = new Map()
  for (const entry of cases().flatMap(c => c.lessons || []).sort((a,b)=>a.at.localeCompare(b.at))) {
    latest.set(entry.key,entry)
  }
  return [...latest.values()].filter(e => !e.retired && (!tags.length || e.tags.some(t=>tags.includes(t))))
    .map(e => {
      let current = false
      try { current = filesHash([e.guard]) === e.guardHash } catch { /* removed guard */ }
      return {...e, current}
    })
}

export function reflect(run, spec, input, at) {
  const {observation,cause,change} = input
  words(observation,'observation')
  words(cause,'cause')
  words(change,'change')
  if (!input.lesson) {
    words(input.noLesson,'reason no new lesson is needed')
    run.retro = {at,observation,cause,change,noLesson:input.noLesson}
    return
  }
  const {rule, guard, probe, retireWhen} = input.lesson
  const name = key(input.lesson.key)
  for (const [field,value] of Object.entries({rule,guard,probe,retireWhen})) words(value,field)
  requireThat(!/^([.]lemmings\/local|specs)\//.test(guard), 'Use a reviewed test, check or standard as the guard')
  local(guard)
  const included = git('ls-files','--cached','--others','--exclude-standard','-z','--',':(literal)'+guard).split('\0')
  requireThat(included.includes(guard), 'Lesson guard must be in the reviewed tree')
  const prev = memory().find(e=>e.key===name)
  if (prev) requireThat(input.lesson.replaces === prev.source, 'To supersede this lesson name its source: ' + prev.source)
  run.lessons.push({key:name,source:run.id,at,tags:spec.tags,rule,guard,probe,retireWhen,
    guardHash:filesHash([guard]), evidence:run.final.fingerprint})
  run.retro = {at,observation,cause,change,lesson:name}
}

export function retire(run, name, reason, at) {
  const entry = memory().find(e=>e.key===name)
  requireThat(entry?.source === run.id, 'Retire the latest lesson in its source case')
  run.lessons.push({key:name,source:run.id,at,retired:words(reason,'retirement evidence')})
}
