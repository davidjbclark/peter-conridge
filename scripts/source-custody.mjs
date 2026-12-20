import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdtempDisposableSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { git, inspectObjects, rejectOriginal, repository, requireCompleteHistory, tree } from './outgoing-history.mjs'

const project = realpathSync(resolve(import.meta.dirname, '..'))
const content = repository + '-content'
const remote = 'https://github.com/' + content + '.git'
const owner = content.split('/')[0]
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const json = (file) => JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
const read = (root, ...args) => git(root, args).toString('utf8').trim()

function check(ok) {
  if (!ok) throw new Error('Incomplete or unsafe private source evidence')
}

function separate(root, other) {
  for (const path of [relative(root, other), relative(other, root)]) {
    check(isAbsolute(path) || path === '..' || path.startsWith('..' + sep))
  }
}

function checkoutPath(path) {
  const root = realpathSync(path)
  separate(project, root)
  check(lstatSync(path).isDirectory())
  return root
}

function filesIn(root, checkout = false) {
  const files = new Map()
  function walk(prefix) {
    for (const item of readdirSync(join(root, prefix), { withFileTypes: true })) {
      const path = prefix + item.name
      if (checkout && path === '.git' && item.isDirectory()) continue
      if (item.isDirectory()) walk(path + '/')
      else {
        check(item.isFile() && !item.name.includes('\\'))
        files.set(path, join(root, path))
      }
    }
  }
  walk('')
  return files
}

function expectedHash(entry) {
  check(typeof entry.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(entry.sha256))
  return entry.sha256.toLowerCase()
}

export function verifyOriginals(directory, inventory) {
  const root = checkoutPath(directory)
  const files = filesIn(root)
  // The archive can include a convenience copy. Trust only the independently
  // supplied inventory when checking the restored files.
  files.delete('inventory.json')
  check(Array.isArray(inventory) && inventory.length === 20 && files.size === inventory.length)
  const seen = new Set()
  let pages = 0
  for (const item of inventory) {
    check(files.has(item.name) && /^[^/]+\.pdf$/i.test(item.name) &&
      Number.isSafeInteger(item.pages) && item.pages > 0)
    const bytes = readFileSync(files.get(item.name))
    const hash = expectedHash(item)
    check(bytes.length === item.bytes && bytes.subarray(0, 1024).includes('%PDF-') &&
      digest(bytes) === hash && !seen.has(hash))
    files.delete(item.name)
    seen.add(hash)
    pages += item.pages
  }
  check(pages === 500)
  return seen.size
}

function fileKind(path) {
  check(!/\.(pdf|docx?|zip|epub)(\W|$)/i.test(path))
  if (path === 'reconciliation.json' || /^converted\/.+\.(jsonl?|txt|md)$/.test(path)) return 'text'
  const image = /^image-masters\/.+\.(png|jpe?g|webp)$/i.exec(path)
  check(image)
  return image[1].toLowerCase().replace('jpeg', 'jpg')
}

function checkBytes(bytes, kind) {
  rejectOriginal(bytes)
  if (kind === 'png') check(bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')))
  else if (kind === 'jpg') check(bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255)
  else if (kind === 'webp') check(bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP')
  else {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    check(!/[\x00-\x08\x0b\x0e-\x1f]|^version https:\/\/git-lfs\.github\.com\/spec/m.test(text))
  }
}

function reviewedHistory(root, head, refs) {
  const commits = read(root, 'rev-list', head).split(/\r?\n/)
  const reviewed = new Set(commits)
  // A lightweight tag may name a reviewed commit. Do not peel annotated
  // tags or other objects whose own contents have not been inspected.
  for (const ref of refs) check(reviewed.has(ref.split(' ')[0]))
  return commits
}

export function inspectCheckout(directory, head) {
  const root = checkoutPath(directory)
  check(typeof head === 'string' && /^[a-f0-9]{40}$/i.test(head) &&
    relative(root, realpathSync(read(root, 'rev-parse', '--show-toplevel'))) === '' &&
    lstatSync(join(root, '.git')).isDirectory() && read(root, 'rev-parse', 'HEAD') === head.toLowerCase())
  requireCompleteHistory(root)
  check(!read(root, 'status', '--porcelain', '--untracked-files=all', '--ignore-submodules=none'))
  const refs = read(root, 'for-each-ref', '--format=%(objectname) %(refname)')
  const commits = reviewedHistory(root, head, refs ? refs.split(/\r?\n/) : [])
  const objects = new Map()
  const current = tree(root, head)
  for (const commit of commits) {
    objects.set(commit, 'commit')
    for (const [path, id] of commit === commits[0] ? current : tree(root, commit)) {
      const kind = fileKind(path)
      check(!objects.has(id) || objects.get(id) === kind)
      objects.set(id, kind)
    }
  }
  const hashes = new Map()
  inspectObjects(root, objects, (bytes, kind, id) => {
    checkBytes(bytes, kind)
    hashes.set(id, digest(bytes))
  })
  const files = filesIn(root, true)
  check(files.size === current.size)
  for (const [path, id] of current) {
    check(files.has(path) && digest(readFileSync(files.get(path))) === hashes.get(id))
    files.set(path, hashes.get(id))
  }
  return { commits: commits.length, files }
}

export function inspectPrivate(root, state) {
  check(state.repository === content && state.visibility === 'PRIVATE' && state.isFork === false &&
    Number.isSafeInteger(state.repositoryId) && state.repositoryId > 0 && state.approvedRepositoryId === state.repositoryId &&
    state.viewer === owner && state.viewerPermission === 'ADMIN' && state.accessComplete === true &&
    Array.isArray(state.collaborators) && state.collaborators.length === 1 && state.collaborators[0] === owner)
  check(read(root, 'remote', 'get-url', '--all', 'origin') === remote &&
    read(root, 'remote', 'get-url', '--push', '--all', 'origin') === remote &&
    read(root, 'symbolic-ref', 'HEAD') === 'refs/heads/main')
  const { commits } = inspectCheckout(root, state.head)
  return { remote, refspec: state.head + ':refs/heads/main', commits }
}

function verifyBundle(bundle, head) {
  // Unpack into an empty object store. A checkout already containing the
  // required objects could hide an incremental or damaged archive.
  const scratch = mkdtempDisposableSync(join(tmpdir(), 'verify-recovery-'))
  try {
    git(scratch.path, ['init', '-q', '--bare'])
    const refs = read(scratch.path, 'bundle', 'unbundle', bundle).split(/\r?\n/)
    check(refs.includes(head + ' refs/heads/main'))
    // Unbundling prints the advertised refs without installing them.
    reviewedHistory(scratch.path, head, refs)
    check(!read(scratch.path, 'fsck', '--full', '--unreachable', '--no-reflogs', head))
  } finally {
    scratch.remove()
  }
}

export function verifyRestore(directory, proof) {
  const root = checkoutPath(directory)
  const source = existsSync(proof.source) ? realpathSync(proof.source) : resolve(proof.source)
  const bundle = realpathSync(proof.bundle)
  separate(project, bundle)
  separate(source, bundle)
  separate(root, bundle)
  separate(source, root)
  const { commits, files } = inspectCheckout(root, proof.head)
  verifyBundle(bundle, proof.head.toLowerCase())
  check(Array.isArray(proof.files) && proof.files.length === files.size &&
    proof.reconciliation === 'reconciliation.json' && files.has(proof.reconciliation))
  const images = new Set([...files.keys()].filter((path) => path.startsWith('image-masters/')))
  check(images.size && Array.isArray(proof.images) && proof.images.length === images.size)
  for (const path of proof.images) check(images.delete(path))
  for (const item of proof.files) {
    check(files.get(item.path) === expectedHash(item))
    files.delete(item.path)
  }
  return { commits, files: proof.files.length, images: proof.images.length }
}

if (import.meta.main) {
  try {
    const [mode, directory, evidence] = process.argv.slice(2)
    separate(realpathSync(directory), realpathSync(evidence))
    separate(project, realpathSync(evidence))
    const input = json(evidence)
    if (mode === 'originals') verifyOriginals(directory, input)
    else if (mode === 'private') inspectPrivate(directory, input)
    else if (mode === 'restore') verifyRestore(directory, input)
    else check(false)
    console.log('Source custody check passed. No remote changes made.')
  } catch {
    console.error('Source custody unverified. Hold the operation and inspect the private evidence.')
    process.exitCode = 1
  }
}
