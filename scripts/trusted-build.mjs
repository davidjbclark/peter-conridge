import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  lstatSync, mkdirSync, mkdtempDisposableSync, readFileSync, realpathSync, renameSync, symlinkSync, writeFileSync,
} from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { validateEdition } from './book-schema.mjs'
import { checkLinks } from './check-links.mjs'
import { verifyPictures } from './image-placements.mjs'
import { git, requireCompleteHistory, tree } from './outgoing-history.mjs'
import { preparePhoto } from './photos.mjs'
import { inspectCheckout } from './source-custody.mjs'

const project = realpathSync(resolve(import.meta.dirname, '..'))
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
const stat = (path) => lstatSync(path, { throwIfNoEntry: false })
const read = (root, ...args) => git(root, args).toString('utf8').trim()

function requireInput(ok) {
  if (!ok) throw new Error('Unverified edition input')
}

function canonical(path) {
  requireInput(isAbsolute(path) && realpathSync(path) === resolve(path))
  return resolve(path)
}

export function outsideCheckouts(path) {
  for (let dir = canonical(path); dir !== dirname(dir); dir = dirname(dir)) {
    requireInput(!stat(join(dir, '.git')))
  }
}

export function readEvidence(path) {
  canonical(path)
  outsideCheckouts(dirname(path))
  requireInput(stat(path).isFile() && stat(path).nlink === 1)
  return JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
}

export function clean(root, revision) {
  requireInput(typeof revision === 'string' && /^[a-f0-9]{40}$/.test(revision) &&
    realpathSync(read(root, 'rev-parse', '--show-toplevel')) === root &&
    read(root, 'rev-parse', 'HEAD') === revision &&
    !read(root, 'status', '--porcelain', '--untracked-files=all', '--ignore-submodules=none'))
}

// Compare an independent manifest to every source blob, including the
// reconciliation record. A clean checkout alone cannot select the edition.
export function verifyInputs(request, kind) {
  const { code, content, review, files, edition, author } = request
  requireInput(kind === 'proof' || kind === 'book')
  requireInput(edition === 'The Meeting of the Waters' && author === 'Peter Conridge')
  if (kind === 'book') {
    requireInput(review?.code === code && review?.content === content &&
      typeof review?.reviewer === 'string' && review.reviewer.trim())
  }
  const checkout = canonical(request.checkout)
  clean(project, code)
  requireCompleteHistory(project)
  const current = inspectCheckout(checkout, content).files
  requireInput(Array.isArray(files) && files.length === current.size)
  const expected = new Map()
  for (const file of files) {
    requireInput(current.has(file.path) && current.get(file.path) === file.sha256 &&
      stat(join(checkout, file.path)).nlink === 1)
    current.delete(file.path)
    expected.set(file.path, file.sha256)
  }
  const inventory = readEvidence(request.inventory)
  const observations = readEvidence(request.observations)
  const original = verifyPictures(checkout, inventory, observations, kind === 'book')
  const book = validateEdition(original)
  const record = { kind, edition, author, code, content, bookDigest: sha256(JSON.stringify(original)) }
  return { book, record, expected, checkout }
}

function put(root, path, bytes) {
  const file = join(root, path)
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  writeFileSync(file, bytes, { flag: 'wx', mode: 0o600 })
}

// No code or configuration from the manuscript checkout is executed.
// Read the static templates from the pinned revision, omitting sample
// assets, its generated picture endpoint and its data module.
function templates(work, code) {
  const source = tree(project, code)
  for (const [path, oid] of source) {
    if (/^src\/(components|pages)\/[^/]+\.astro$|^src\/styles\/[^/]+\.css$/.test(path) ||
        /^public\/fonts\/[^/]+\.(woff2|txt)$/.test(path) || path === 'public/_redirects' || path === 'public/reader.js' ||
        path === 'astro.config.mjs' || path === 'package.json') {
      put(work, path, git(project, ['cat-file', 'blob', oid]))
    }
  }
  // The data stays in a private JSON file outside Astro's public directory.
  put(work, 'src/book.ts', `
    import { readFileSync } from 'node:fs'
    const data = JSON.parse(readFileSync('reader.json', 'utf8'))
    export const edition = { label: data.label, sample: false }
    export const images = new Map(data.images.map(image => [image.id, image]))
    export const frontispiece = images.get(data.frontispiece)
    export const sections = data.sections.map(section => ({
      ...section, href: '/' + section.id.replace('chapter-', 'chapter/') + '/'
    }))
  `)
  // Keep caches local to this disposable build. Only the installed Astro
  // dependency is linked from the code checkout.
  mkdirSync(join(work, 'node_modules'))
  symlinkSync(realpathSync(join(project, 'node_modules/astro')), join(work, 'node_modules/astro'), 'junction')
}

export async function render(work, { book, record, expected, checkout }) {
  templates(work, record.code)
  const images = []
  for (let i = 0; i < book.images.length; i += 4) {
    const batch = await Promise.all(book.images.slice(i, i + 4).map(async (image) => {
      const path = 'image-masters/' + image.id + '.png'
      const bytes = readFileSync(canonical(join(checkout, path)))
      requireInput(sha256(bytes) === expected.get(path))
      return preparePhoto(image, bytes)
    }))
    // No outstanding worker may write into scratch after a sibling fails.
    for (const { files, photo } of batch) {
      for (const [name, data] of files) put(work, 'public/plates/' + name, data)
      images.push(photo)
    }
  }
  const label = record.kind === 'proof' ? 'Private proof' : ''
  put(work, 'reader.json', JSON.stringify({ ...book, label, images }))
  execFileSync(process.execPath, [join(project, 'node_modules/astro/bin/astro.mjs'), 'build'], {
    cwd: work, env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' }, stdio: 'pipe', timeout: 120_000,
  })
  const site = join(work, 'build/preview')
  checkLinks(site)
  return site
}

async function stage(kind, input) {
  const request = readEvidence(input)
  requireInput(isAbsolute(request.output))
  const output = resolve(request.output)
  const parent = dirname(output)
  outsideCheckouts(parent)
  requireInput(!stat(output))
  const verified = verifyInputs(request, kind)
  // A crash can leave temporary work, never an apparently complete stage.
  const work = mkdtempDisposableSync(join(parent, '.reader-'))
  try {
    const site = await render(work.path, verified)
    clean(project, request.code)
    clean(verified.checkout, request.content)
    const ready = join(work.path, 'ready')
    put(ready, 'stage.json', JSON.stringify(verified.record) + '\n')
    renameSync(site, join(ready, 'site'))
    outsideCheckouts(parent)
    requireInput(!stat(output))
    renameSync(ready, output)
  } finally {
    work.remove()
  }
}

if (import.meta.main) {
  try {
    requireInput(process.argv.length === 4)
    await stage(process.argv[2], process.argv[3])
    console.log(process.argv[2] === 'proof'
      ? 'Private proof created. Reviews are outstanding.'
      : 'Edition staged for verification. No release created.')
  } catch {
    console.error('Edition build stopped. Check private inputs, approved revisions and staging location.')
    process.exitCode = 1
  }
}
