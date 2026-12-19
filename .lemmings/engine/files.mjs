import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'

export function requireThat(ok, message) {
  if (!ok) throw new Error(message)
}

export function words(value, label) {
  requireThat(typeof value === 'string' && value.trim().length > 0, 'Missing ' + label)
  return value.trim()
}

export function key(value) {
  requireThat(typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(value)
    && !Object.hasOwn(Object.prototype, value), 'Invalid identifier: ' + value)
  return value
}

// Project-generated paths must stay inside the checkout, even through parent links.
export function local(file, base = process.cwd()) {
  const parts = words(file, 'path').split('/')
  let current = base
  for (const part of parts) {
    requireThat(part && part !== '..' && part !== '.' && !/[:\\]/.test(part) && part !== '.git', 'Unsafe path: ' + file)
    current = path.join(current, part)
    requireThat(!fs.lstatSync(current, {throwIfNoEntry:false})?.isSymbolicLink(), 'Refusing link: ' + current)
  }
  return current
}

export function read(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
}

export function save(file, data) {
  fs.mkdirSync(path.dirname(file), {recursive:true})
  const temp = file + '.' + randomUUID() + '.lemmings-tmp'
  fs.writeFileSync(temp, JSON.stringify(data, null, 2) + '\n', {flag:'wx'})
  fs.renameSync(temp, file)
}

export function git(...args) {
  const r = spawnSync('git', args, {encoding:'utf8', maxBuffer:64*1024*1024})
  requireThat(r.status === 0, r.stderr || 'Git failed')
  return r.stdout
}

export function revision() {
  const head = spawnSync('git',['rev-parse','--verify','--quiet','HEAD'],{encoding:'utf8'})
  requireThat(head.status===0 || head.status===1,'Cannot read the current revision')
  return head.status===0 ? head.stdout.trim() : 'unborn'
}

export function digest(value) {
  return createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex')
}

export function filesHash(files) {
  return digest(files.map(file => [file, digest(fs.readFileSync(local(file)))]))
}

// Hash delivered content rather than Git staging choices. Hash every non-ignored
// input including untracked files. Receipts, private scratch and memory are separate.
export function fingerprint(except = []) {
  requireThat(!git('rev-parse','--show-prefix').trim(), 'Run from the Git root')
  requireThat(!git('ls-files','--unmerged'), 'Resolve the merge before verification')
  const names = git('ls-files','--cached','--others','--exclude-standard','-z').split('\0').filter(Boolean)
  const hash = createHash('sha256')
  for (const name of [...new Set(names)].sort()) {
    if (/^specs\/[^/]+\/record\.json$|^\.lemmings\/local\/|^\.lemmings\/[^/]+\.lock$/.test(name) || except.includes(name)) continue
    const info = fs.lstatSync(name,{throwIfNoEntry:false})
    if (!info) continue
    requireThat(info.isFile() || info.isSymbolicLink(), 'Unsupported input (submodule or directory): ' + name)
    const body = info.isSymbolicLink() ? fs.readlinkSync(name) : fs.readFileSync(name)
    hash.update(JSON.stringify([name,info.mode & 0o170111,digest(body)]))
  }
  return hash.digest('hex')
}

export function locked(fn) {
  const file = local('.lemmings/team.lock')
  let fd
  try {
    fd = fs.openSync(file, 'wx')
    fs.writeFileSync(fd, String(process.pid))
    return fn()
  } finally {
    if (fd !== undefined) {
      fs.closeSync(fd)
      fs.unlinkSync(file)
    }
  }
}
