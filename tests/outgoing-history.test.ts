import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempDisposableSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { expect, test } from 'vitest'

const origin = 'https://github.com/davidjbclark/peter-conridge.git'
const branch = 'book-topic'
const pdf = Buffer.from('%' + 'PDF-1.7\nSynthetic example\n%%EOF')
const converted = JSON.stringify({ sourcePage: 12, blocks: [{ text: 'Invented sample', bbox: [1, 2, 3, 4] }] })
const registry = JSON.parse(readFileSync('.lemmings/project.json', 'utf8'))
const [, ...guard] = registry.checks['private-sources'].argv

function fixture(run: (repo: ReturnType<typeof init>) => void) {
  const dir = mkdtempDisposableSync('build/outgoing-')
  try {
    run(init(dir.path))
  } finally {
    dir.remove()
  }
}

function init(root: string) {
  const git = (...args: string[]) => execFileSync('git', [
    '-c', 'user.name=Example Reader', '-c', 'user.email=reader@example.invalid',
    '-c', 'commit.gpgSign=false', '-c', 'core.autocrlf=false', ...args,
  ], { cwd: root, encoding: 'utf8', stdio: 'pipe' }).trim()
  const put = (name: string, body: string | Buffer) => {
    const file = join(root, name)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, body)
  }
  const commit = () => {
    git('add', '-A')
    git('commit', '-qm', 'Update synthetic example')
    return git('rev-parse', 'HEAD')
  }
  git('init', '-q', '-b', branch)
  git('remote', 'add', 'origin', origin)
  cpSync('.lemmings/engine/files.mjs', join(root, '.lemmings/engine/files.mjs'))
  const base = commit()
  git('update-ref', 'refs/remotes/origin/master', base)
  put('sample.txt', 'invented')
  const head = commit()
  return { root, git, put, commit, target: { base, head, branch } }
}

function currentTree(root: string) {
  return execFileSync(process.execPath, guard, { cwd: root, encoding: 'utf8', stdio: 'pipe' }).trim()
}

async function inspector() {
  // Exercise the installed file-list guard until the outgoing check is added.
  if (!existsSync('scripts/outgoing-history.mjs')) return currentTree
  const path = '../scripts/outgoing-history.mjs'
  return (await import(/* @vite-ignore */ path)).inspectOutgoing
}

test('refuses deleted originals and private output even when the current file list passes', async () => {
  const inspect = await inspector()
  for (const [name, body] of [['source.PdF', pdf], ['book-private/section.json', converted]] as const) {
    fixture(({ root, target, put, commit, git }) => {
      put(name, body)
      commit()
      unlinkSync(join(root, name))
      target.head = commit()
      expect(currentTree(root)).toBe('Book source check passed')
      expect(() => inspect(root, target)).toThrow(/private|original/i)
      expect(git('rev-parse', 'refs/remotes/origin/master')).toBe(target.base)
    })
  }
}, 30000)

test('inspects all merge parents, renamed files and disguised source bytes', async () => {
  const inspect = await inspector()
  fixture(({ root, target, put, git, commit }) => {
    git('switch', '-qc', 'side')
    put('photo.png', Buffer.concat([Buffer.from('  '), pdf]))
    commit()
    git('mv', 'photo.png', 'notes.dat')
    commit()
    unlinkSync(join(root, 'notes.dat'))
    commit()
    git('switch', '-q', branch)
    git('merge', '--no-ff', '-qm', 'Merge synthetic example', 'side')
    target.head = git('rev-parse', 'HEAD')
    expect(() => inspect(root, target)).toThrow(/private|original/i)
  })
  for (const [name, body] of [
    ['raw/notes.DOCX', 'invented'], ['ordinary.json', converted], ['nested/book-private/data.txt', 'invented'],
    ['photo.dat', Buffer.from([0x50, 0x4b, 3, 4, 1, 2, 3])],
  ] as const) {
    fixture(({ root, target, put, commit }) => {
      put(name, body)
      target.head = commit()
      expect(() => inspect(root, target)).toThrow(/private|original/i)
    })
  }
}, 30000)

test('binds a clean review to the exact outgoing commit, trusted base and public topic destination', async () => {
  const inspect = await inspector()
  fixture(({ root, git, put, commit, target }) => {
    const plan = { remote: origin, refspec: target.head + ':refs/heads/' + branch, commits: 1 }
    expect(inspect(root, target)).toMatchObject(plan)
    const args = [resolve('scripts/outgoing-history.mjs'), target.base, target.head, branch]
    const check = () => execFileSync(process.execPath, args, { cwd: root, encoding: 'utf8', stdio: 'pipe' })
    expect(JSON.parse(check())).toEqual(plan)
    for (const patch of [{ branch: 'main' }, { branch: 'other' }, { head: target.base },
      { base: target.head }, { base: '0'.repeat(40) }, { base: 'HEAD' }]) {
      expect(() => inspect(root, { ...target, ...patch })).toThrow()
    }
    put('notes.dat', pdf)
    expect(() => inspect(root, target)).toThrow()
    expect(check).toThrow()
    git('add', 'notes.dat')
    expect(() => inspect(root, target)).toThrow()
    unlinkSync(join(root, 'notes.dat'))
    put('sample.txt', 'another sample')
    const newer = commit()
    expect(() => inspect(root, target)).toThrow()
    target.head = newer
    git('remote', 'set-url', '--push', 'origin', 'https://example.invalid/unverified.git')
    expect(() => inspect(root, target)).toThrow()
    git('remote', 'set-url', '--push', 'origin', origin)
    put('.git/shallow', target.base + '\n')
    expect(() => inspect(root, target)).toThrow(/shallow|incomplete/i)
  })
}, 30000)
