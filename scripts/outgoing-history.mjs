import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, realpathSync } from 'node:fs'
import { resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { inventoryDigest } from './rendered-edition.mjs'
import { verifySite } from './static-edition.mjs'

export const repository = 'davidjbclark/peter-conridge'
const origin = 'https://github.com/' + repository + '.git'
const oid = /^[a-f0-9]{40}$/

export function isTopic(branch) {
  return typeof branch === 'string' && /^[\w][\w./-]*$/.test(branch) &&
    !/^(main|master|HEAD|refs\/.*)$/i.test(branch) && !branch.includes('..')
}

export function git(root, args, input, maxBuffer = 64 * 1024 * 1024) {
  const result = spawnSync('git', ['--no-replace-objects', ...args], {
    cwd: root, input, maxBuffer, timeout: 30000,
    env: { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_OPTIONAL_LOCKS: '0' },
  })
  if (result.status !== 0) throw new Error('Incomplete Git history or invalid push target')
  return result.stdout
}

function refuse() {
  // Avoid copying suspect paths, material or Git diagnostics into logs.
  throw new Error('Potential private material or original in outgoing history')
}

function plainText(bytes) {
  if (bytes.includes(0)) refuse()
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    refuse()
  }
}

function checkName(path) {
  const name = path.normalize('NFKC').toLowerCase()
  if (/[\x00-\x1f\\:]/.test(name) || /\.(pdf|docx?|zip|7z|rar|tar|gz|epub)(?:\W|$)/.test(name) ||
      /(^|\/)(\.lemmings\/local|\.env|private|book-private|book-content|peter-conridge-content|converted|originals|pdfs|image-masters|reconciliation)([./_-]|$)/.test(name)) refuse()
}

export function rejectOriginal(bytes) {
  if (/%PDF-\d|JVBERi0[A-Za-z0-9+/]/i.test(bytes.toString('latin1'))) refuse()
}

function checkContent(bytes, kind) {
  rejectOriginal(bytes)
  if (kind === 'font') {
    // Only allow the local WOFF2 assets, with no attached private data.
    if (bytes.length < 48 || bytes.toString('latin1', 0, 4) !== 'wOF2' ||
        bytes.readUInt32BE(8) !== bytes.length || !bytes.readUInt16BE(12) ||
        bytes.readUInt16BE(14) !== 0 || bytes.readUInt32BE(20) > bytes.length - 48 ||
        bytes.readUInt32BE(40) || bytes.readUInt32BE(44)) refuse()
    return
  }
  const text = plainText(bytes)
  if (/[\x01-\x08\x0b\x0e-\x1f]|^version https:\/\/git-lfs\.github\.com\/spec/m.test(text) ||
      /"(?:source[_-]?page|pdf[_-]?page|bbox|source[_-]?pdf|image[_-]?masters)"\s*:/i.test(text) ||
      /(?:[a-z]:[\\/]+users[\\/]+|\/(?:users|home)\/)[^\s/\\]+[\\/]+(?:downloads|peterconridge-private)/i.test(text)) refuse()
}

// List paths for each tree separately. A single rev-list --objects can
// collapse multiple names for the same blob, including a private alias.
export function tree(root, revision) {
  const entries = plainPaths(git(root, ['ls-tree', '-rz', '--full-tree', revision]))
  const files = new Map()
  for (const entry of entries) {
    const match = /^(100644|100755) blob ([a-f0-9]{40})\t(.+)$/s.exec(entry)
    if (!match) refuse()
    files.set(match[3], match[2])
  }
  return files
}

function plainPaths(bytes) {
  if (!bytes.length) return []
  const paths = new TextDecoder('utf-8', { fatal: true }).decode(bytes).split('\0')
  if (paths.pop() !== '') throw new Error('Incomplete Git tree')
  return paths
}

// Bound memory by the largest individual object or a small group. An
// illustrated edition can easily exceed the Git command's buffer in total.
export function inspectObjects(root, objects, check = checkContent) {
  const ids = [...objects.keys()]
  const sizes = plainText(git(root, ['cat-file', '--batch-check=%(objectsize)'], ids.join('\n') + '\n'))
    .trim().split('\n').map(Number)
  if (sizes.length !== ids.length || !sizes.every(Number.isSafeInteger)) throw new Error('Missing Git objects')
  let start = 0
  while (start < ids.length) {
    let end = start
    let bytes = 0
    do {
      bytes += sizes[end++] + 100
    } while (end < ids.length && bytes + sizes[end] < 16 * 1024 * 1024)
    const batch = ids.slice(start, end)
    const data = git(root, ['cat-file', '--batch'], batch.join('\n') + '\n', bytes)
    readBatch(data, objects, batch, check)
    start = end
  }
}

function readBatch(data, objects, ids, check) {
  let offset = 0
  for (const id of ids) {
    const kind = objects.get(id)
    const end = data.indexOf(10, offset)
    const [hash, type, size] = data.toString('ascii', offset, end).split(' ')
    if (end < 0 || hash !== id || type !== (kind === 'commit' ? 'commit' : 'blob') ||
        !/^\d+$/.test(size)) throw new Error('Incomplete Git object')
    offset = end + 1
    const bytes = data.subarray(offset, offset + Number(size))
    offset += Number(size)
    if (data[offset++] !== 10) throw new Error('Truncated Git object')
    check(bytes, kind, id)
  }
}

export function requireCompleteHistory(root) {
  const read = (...args) => plainText(git(root, args)).trim()
  if (read('rev-parse', '--is-shallow-repository') !== 'false' ||
      existsSync(resolve(root, read('rev-parse', '--git-path', 'info/grafts'))) ||
      read('for-each-ref', 'refs/replace')) throw new Error('Shallow or incomplete history')
}

// Compare Git bytes too. A clean checkout can still have filters or line
// ending conversions. Hash each distinct blob once, retaining every name.
function inspectSite(root, site) {
  const approved = verifySite(resolve(root, 'site'))
  const blobs = new Map(Array.from(site.values(), (id) => [id, 'blob']))
  const hashes = new Map()
  inspectObjects(root, blobs, (bytes, _, id) => hashes.set(id, createHash('sha256').update(bytes).digest('hex')))
  const files = Array.from(site, ([path, id]) => [path, hashes.get(id)])
  if (inventoryDigest(files) !== approved) refuse()
}

export function inspectOutgoing(root, { base, head, branch }) {
  const read = (...args) => plainText(git(root, args)).trim()
  if (!oid.test(base) || !oid.test(head) || !isTopic(branch) ||
      realpathSync(read('rev-parse', '--show-toplevel')) !== realpathSync(root) ||
      read('remote', 'get-url', '--all', 'origin') !== origin ||
      read('remote', 'get-url', '--push', '--all', 'origin') !== origin ||
      read('symbolic-ref', 'HEAD') !== 'refs/heads/' + branch || read('rev-parse', 'HEAD') !== head) {
    throw new Error('Unknown repository, branch or revision')
  }
  requireCompleteHistory(root)
  const refs = new Map(read('for-each-ref', '--format=%(refname:strip=3) %(objectname)', 'refs/remotes/origin/')
    .split('\n').map((line) => line.split(' ')))
  if ((refs.get('main') ?? refs.get('master')) !== base || head === base) throw new Error('Unknown base')
  read('merge-base', '--is-ancestor', base, head)
  if (refs.has(branch)) read('merge-base', '--is-ancestor', refs.get(branch), head)
  if (read('status', '--porcelain', '--untracked-files=all', '--ignore-submodules=none')) {
    throw new Error('Review requires a clean current tree')
  }

  const commits = read('rev-list', '--parents', '--topo-order', '--reverse', head, '--not', base).split('\n')
  const publicTree = tree(root, base)
  const published = new Map()
  function hasSite(parent) {
    // A topic can fork from an ancestor of base. That parent is excluded
    // from rev-list, so look up its own tree once at the boundary.
    if (!published.has(parent)) {
      const files = parent === base ? publicTree : tree(root, parent)
      published.set(parent, [...files.keys()].some((path) => path.startsWith('site/')))
    }
    return published.get(parent)
  }
  let site
  const objects = new Map()
  for (const line of commits) {
    const [commit, ...parents] = line.split(' ')
    const snapshot = new Map()
    objects.set(commit, 'commit')
    for (const [path, blob] of tree(root, commit)) {
      checkName(path)
      if (path.startsWith('site/')) {
        snapshot.set(path.slice(5), blob)
        continue
      }
      if (/^site(?:\/|$)/i.test(path.normalize('NFKC'))) refuse()
      // Earlier snapshots can still contain pre-migration public photos.
      // Only the identical path AND object on the verified base qualify.
      if (commit !== head && publicTree.get(path) === blob) continue
      const kind = /^public\/fonts\/[^/]+\.woff2$/.test(path) ? 'font' : 'text'
      if (kind === 'font' && publicTree.get(path) !== blob) refuse()
      if (objects.has(blob) && objects.get(blob) !== kind) refuse()
      objects.set(blob, kind)
    }
    // Pre-import ancestors can lack site/. Once a branch has the edition,
    // neither a temporary deletion nor a substitution may enter its history.
    if (snapshot.size) {
      site ??= snapshot
      if (!isDeepStrictEqual(snapshot, site)) refuse()
    } else if (parents.some(hasSite)) refuse()
    published.set(commit, snapshot.size > 0)
  }
  if (site) inspectSite(root, site)
  inspectObjects(root, objects)
  return { remote: origin, refspec: head + ':refs/heads/' + branch, commits: commits.length }
}

if (import.meta.main) {
  try {
    const [base, head, branch] = process.argv.slice(2)
    console.log(JSON.stringify(inspectOutgoing(process.cwd(), { base, head, branch })))
  } catch {
    console.error('Hold push. Review history, private material, checkout and destination.')
    process.exitCode = 1
  }
}
