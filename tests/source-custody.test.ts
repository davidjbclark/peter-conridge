import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempDisposableSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gunzipSync, gzipSync } from 'node:zlib'
import { expect, test } from 'vitest'

const owner = 'davidjbclark'
const repository = owner + '/peter-conridge-content'
const remote = 'https://github.com/' + repository + '.git'
const access = {
  repository, repositoryId: 901, approvedRepositoryId: 901, visibility: 'PRIVATE', isFork: false,
  viewer: owner, viewerPermission: 'ADMIN', accessComplete: true, collaborators: [owner],
}
const image = 'image-masters/landing.png'
const reconciliation = 'reconciliation.json'
const text = 'converted/section.json'
const original = '%' + 'PDF-1.7\nSynthetic page\n%%EOF'
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64')

function git(cwd: string, ...args: string[]) {
  return execFileSync('git', [
    '-c', 'user.name=Example Reader', '-c', 'user.email=reader@example.invalid',
    '-c', 'commit.gpgSign=false', '-c', 'core.autocrlf=false', ...args,
  ], { cwd, encoding: 'utf8', stdio: 'pipe' }).trim()
}

function put(root: string, path: string, bytes: string | Buffer) {
  const file = join(root, path)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, bytes)
  return { path, sha256: createHash('sha256').update(bytes).digest('hex') }
}

function commit(root: string) {
  git(root, 'add', '-A')
  git(root, 'commit', '-qm', 'Synthetic content')
  return git(root, 'rev-parse', 'HEAD')
}

function fixture(run: (repo: ReturnType<typeof init>) => void) {
  const dir = mkdtempDisposableSync(join(tmpdir(), 'book-custody-'))
  try {
    run(init(dir.path))
  } finally {
    dir.remove()
  }
}

function init(parent: string) {
  const root = join(parent, 'work')
  mkdirSync(root)
  git(root, 'init', '-qb', 'main')
  git(root, 'remote', 'add', 'origin', remote)
  const files = [put(root, text, JSON.stringify({ sourcePage: 1, text: 'Invented landing' }))]
  const first = commit(root)
  files.push(put(root, image, pixel), put(root, reconciliation, JSON.stringify({ images: [image] })))
  const head = commit(root)
  return { parent, root, first, head, approval: { head, files, images: [image], reconciliation } }
}

function fileListGuard(root: string) {
  const registry = JSON.parse(readFileSync('.lemmings/project.json', 'utf8'))
  const [, mode, flag, code] = registry.checks['private-sources'].argv
  const helper = pathToFileURL(resolve('.lemmings/engine/files.mjs')).href
  return execFileSync(process.execPath, [mode, flag, code.replace('./.lemmings/engine/files.mjs', helper)],
    { cwd: root, encoding: 'utf8', stdio: 'pipe' }).trim()
}

async function custody() {
  if (!existsSync('scripts/source-custody.mjs')) {
    return { inspectPrivate: fileListGuard, verifyRestore: fileListGuard }
  }
  const path = '../scripts/source-custody.mjs'
  return import(/* @vite-ignore */ path)
}

test('refuses originals in private history even after deletion or disguise', async () => {
  const { inspectPrivate } = await custody()
  for (const [name, bytes] of [['chapter.PDF', 'example'], ['image-masters/river.png', original]]) {
    fixture(({ root }) => {
      put(root, name, bytes)
      commit(root)
      unlinkSync(join(root, name))
      const head = commit(root)
      expect(fileListGuard(root)).toBe('Book source check passed')
      expect(() => inspectPrivate(root, { ...access, head })).toThrow(/private|original/i)
    })
  }
}, 30000)

test('accepts converted material only for the verified restricted private repository and reviewed commit', async () => {
  const { inspectPrivate } = await custody()
  fixture(({ root, head, first }) => {
    const state = { ...access, head }
    expect(inspectPrivate(root, state)).toMatchObject({ remote, refspec: head + ':refs/heads/main', commits: 2 })
    for (const patch of [
      { visibility: 'PUBLIC' }, { isFork: true }, { repository: 'another/content' }, { repositoryId: 902 },
      { viewerPermission: 'READ' }, { viewer: 'other' }, { accessComplete: false },
      { collaborators: [owner, 'unexpected'] }, { collaborators: [] }, { head: first },
    ]) expect(() => inspectPrivate(root, { ...state, ...patch })).toThrow()
    put(root, 'extra.dat', original)
    expect(() => inspectPrivate(root, state)).toThrow()
    unlinkSync(join(root, 'extra.dat'))
    git(root, 'remote', 'set-url', '--push', 'origin', 'https://github.com/davidjbclark/peter-conridge.git')
    expect(() => inspectPrivate(root, state)).toThrow()
  })
}, 30000)

test('matches all twenty independent original digests after archive recovery', async () => {
  const { verifyOriginals } = await custody()
  const dir = mkdtempDisposableSync(join(tmpdir(), 'archive-example-'))
  try {
    const source = join(dir.path, 'source')
    const restore = join(dir.path, 'restored')
    const inventory = Array.from({ length: 20 }, (_, i) => {
      const name = `item-${i}.pdf`
      const { sha256 } = put(source, name, original + i)
      return { name, bytes: Buffer.byteLength(original + i), pages: 25, sha256 }
    })
    const archive = gzipSync(JSON.stringify(inventory.map(({ name }) => readFileSync(join(source, name), 'utf8'))))
    const pages = JSON.parse(gunzipSync(archive).toString())
    inventory.forEach(({ name }, i) => put(restore, name, pages[i]))
    expect(verifyOriginals(restore, inventory)).toBe(20)
    const file = join(dir.path, 'inventory.json')
    writeFileSync(file, JSON.stringify(inventory))
    const args = ['scripts/source-custody.mjs', 'originals', restore, file]
    const check = () => execFileSync(process.execPath, args, { stdio: 'pipe' })
    expect(check).not.toThrow()
    expect(() => verifyOriginals(restore, [...inventory.slice(1), inventory[1]])).toThrow()
    expect(() => verifyOriginals(restore, inventory.map((entry) => ({ ...entry, bytes: 1 })))).toThrow()
    put(restore, inventory[0].name, pages[1])
    expect(() => verifyOriginals(restore, inventory)).toThrow()
    expect(check).toThrow()
    unlinkSync(join(restore, inventory[0].name))
    expect(() => verifyOriginals(restore, inventory.slice(1))).toThrow()
  } finally {
    dir.remove()
  }
})

test('requires a clean full-history restore with the approved files, reconciliation and every image', async () => {
  const { verifyRestore } = await custody()
  fixture(({ root, parent, approval, first, head }) => {
    const bundle = join(parent, 'backup.bundle')
    const restored = join(parent, 'recovered')
    git(root, 'bundle', 'create', bundle, '--all')
    mkdirSync(restored)
    git(restored, 'init', '-qb', 'main')
    git(restored, 'bundle', 'unbundle', bundle)
    git(restored, 'switch', '-q', '--detach', head)
    const proof = { ...approval, source: root, bundle }
    expect(verifyRestore(restored, proof)).toMatchObject({ commits: 2, files: 3, images: 1 })
    expect(() => verifyRestore(root, proof)).toThrow()
    for (const patch of [
      { head: first }, { images: [] }, { images: [text] }, { reconciliation: text },
      { files: approval.files.slice(1) },
      { files: approval.files.map((file) => ({ ...file, sha256: approval.files[1].sha256 })) },
    ]) expect(() => verifyRestore(restored, { ...proof, ...patch })).toThrow()
    put(restored, '.git/shallow', first + '\n')
    expect(() => verifyRestore(restored, proof)).toThrow()
    unlinkSync(join(restored, '.git/shallow'))
    put(restored, reconciliation, '{}')
    expect(() => verifyRestore(restored, proof)).toThrow()
    git(restored, 'restore', '--', reconciliation)
    unlinkSync(join(restored, image))
    expect(() => verifyRestore(restored, proof)).toThrow()
    put(restored, image, pixel)
    writeFileSync(bundle, 'interrupted backup')
    expect(() => verifyRestore(restored, proof)).toThrow()
  })
}, 30000)

function addSideHistory(root: string) {
  const current = git(root, 'rev-parse', 'HEAD')
  git(root, 'switch', '-qc', 'side')
  put(root, 'discarded.pdf', original)
  const side = commit(root)
  git(root, 'switch', '-q', '--detach', current)
  return side
}

function recover(parent: string, bundle: string, head: string) {
  const restored = join(parent, 'recovered')
  mkdirSync(restored)
  git(restored, 'init', '-qb', 'main')
  git(restored, 'bundle', 'unbundle', bundle)
  git(restored, 'switch', '-q', '--detach', head)
  return restored
}

test('refuses private checkout refs outside the approved main ancestry', async () => {
  const { inspectPrivate } = await custody()
  fixture(({ root, first, head }) => {
    git(root, 'tag', 'prior', first)
    expect(inspectPrivate(root, { ...access, head }).commits).toBe(2)
    addSideHistory(root)
    git(root, 'switch', '-q', 'main')
    expect(git(root, 'status', '--porcelain')).toBe('')
    expect(git(root, 'rev-parse', 'HEAD')).toBe(head)
    expect(() => inspectPrivate(root, { ...access, head })).toThrow()
  })
}, 30000)

test('checks every advertised bundle ref even when only the approved head is restored', async () => {
  const { verifyRestore } = await custody()
  fixture(({ root, parent, head, approval }) => {
    const bundle = join(parent, 'backup.bundle')
    addSideHistory(root)
    git(root, 'switch', '-q', 'main')
    git(root, 'bundle', 'create', bundle, '--all')
    const restored = recover(parent, bundle, head)
    expect(git(restored, 'for-each-ref')).toBe('')
    expect(() => verifyRestore(restored, { ...approval, source: join(parent, 'lost'), bundle })).toThrow()
  })
}, 30000)

test('recovers without the source and independently refuses unreviewed refs in the restored repository', async () => {
  const { verifyRestore } = await custody()
  fixture(({ root, parent, head, approval }) => {
    const bundle = join(parent, 'backup.bundle')
    git(root, 'bundle', 'create', bundle, '--all')
    const restored = recover(parent, bundle, head)
    const proof = { ...approval, source: join(parent, 'lost'), bundle }
    expect(verifyRestore(restored, proof)).toMatchObject({ commits: 2, files: 3, images: 1 })
    const side = addSideHistory(restored)
    git(restored, 'update-ref', 'refs/tags/unreviewed', side)
    git(restored, 'update-ref', '-d', 'refs/heads/side')
    expect(git(restored, 'rev-parse', 'HEAD')).toBe(head)
    expect(() => verifyRestore(restored, proof)).toThrow()
  })
}, 30000)
