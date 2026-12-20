import fs from 'node:fs'
import { spawnSync } from 'node:child_process'
import { digest, fingerprint, key, local, read, requireThat, words } from './files.mjs'

export function config() {
  const p = read(local('.lemmings/project.json'))
  requireThat(Array.isArray(p.required) && p.required.length && p.checks, 'Configure required checks in .lemmings/project.json')
  for (const id of p.required) requireThat(Object.hasOwn(p.checks, key(id)), 'Unknown required check ' + id)
  for (const [id, item] of Object.entries(p.checks)) {
    key(id)
    requireThat(Array.isArray(item.argv) && item.argv.length && item.argv.every(s=>typeof s==='string'), 'Invalid command: ' + id)
    words(item.argv[0], id+'.argv[0]')
    for (const field of ['pass','block',...(item.fail ? ['fail'] : [])]) {
      const pattern = new RegExp(words(item[field], id + '.' + field),'im')
      requireThat(!pattern.test(''), 'Pattern matches empty evidence: ' + id + '.' + field)
    }
  }
  return p
}

export function architecture(project) {
  for (const rule of project.boundaries ?? []) {
    const pattern = new RegExp(words(rule.forbid, 'forbidden pattern'), 'm')
    const patternPath = words(rule.files,'boundary glob')
    requireThat(!patternPath.startsWith('/') && !patternPath.includes('..') && !/[:\\]/.test(patternPath),'Invalid project glob')
    const files = Array.from(fs.globSync(patternPath))
    requireThat(files.length > 0, 'Empty architecture check: ' + rule.files)
    for (const file of files) {
      const lines = fs.readFileSync(local(file.replaceAll('\\','/')), 'utf8')
      requireThat(!pattern.test(lines), file + ' violates ' + rule.id + '. ' + words(rule.remedy,'remedy'))
    }
  }
}

// Only named, repository-owned commands run. Evidence and learned text are never commands.
export function check(project, id, red = false) {
  const item = project.checks[key(id)]
  requireThat(item && Array.isArray(item.argv) && item.argv.every(s=>typeof s === 'string') && item.argv.length, 'Unknown or empty check ' + id)
  const [cmd,...args] = item.argv
  const before = fingerprint()
  const result = spawnSync(cmd,args,{encoding:'utf8',shell:false,timeout:item.timeoutMs ?? 180000,maxBuffer:16*1024*1024})
  if (result.error) throw result.error
  const output = result.stdout + '\n' + result.stderr
  process.stderr.write(output.trim().slice(-2200) + '\n')
  requireThat(result.status !== null && fingerprint() === before, 'Check interrupted or changed project inputs: ' + id)
  const matches = field => new RegExp(words(item[field], id + '.' + field),'im').exec(output)
  const pass = matches('pass')
  const blocked = matches('block')
  const failure = item.fail ? matches('fail') : null
  requireThat(!blocked, 'Blocked check ' + id + ': ' + blocked?.[0])
  if (red) requireThat(result.status !== 0 && failure, 'Expected an observed assertion failure for ' + id)
  else requireThat(result.status === 0 && pass && !failure, 'Missing passing evidence for ' + id)
  return {id, argv:item.argv, exit:result.status, match:(red ? failure : pass)[0], outputDigest:digest(output), fingerprint:before}
}

export function verify() {
  const p = config()
  const hash = fingerprint()
  architecture(p)
  const results = p.required.map(id => check(p,id))
  requireThat(hash === fingerprint(), 'Inputs changed during verification')
  return {fingerprint:hash, results}
}
