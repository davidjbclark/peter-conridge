import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import {
  cpSync, globSync, linkSync, mkdirSync, mkdtempDisposableSync, readFileSync, unlinkSync, writeFileSync,
} from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { join } from 'node:path'
import { load } from 'cheerio'
import { expect, test } from 'vitest'
import { checkLinks } from '../scripts/check-links.mjs'
import { inspectOutgoing } from '../scripts/outgoing-history.mjs'
import { siteDigest } from '../scripts/rendered-edition.mjs'
import { readRoutes } from '../scripts/routes.mjs'

const approved = 'bc55f7a0dd8a45a9d38a32244221f5efce07c5d64bd7ffc6e405f9972d2c0bf4'

test('previews the paginated edition and eight legacy redirects by default', async () => {
  const socket = createServer().listen(0, '127.0.0.1')
  await once(socket, 'listening')
  const { port } = socket.address() as AddressInfo
  socket.close()
  await once(socket, 'close')
  const [node, ...args] = JSON.parse(readFileSync('package.json', 'utf8')).scripts.preview.split(' ')
  expect(node).toBe('node')
  const server = spawn(process.execPath, [...args, '--port', String(port)])
  const get = (path: string) => fetch('http://127.0.0.1:' + port + path, {
    redirect: 'manual', signal: AbortSignal.timeout(5000),
  })
  try {
    await once(server.stdout, 'data', { signal: AbortSignal.timeout(15000) })
    const cover = await get('/')
    expect(cover.status).toBe(200)
    const html = await cover.text()
    expect(/Sample edition|Private proof/i.test(html), 'public edition on the cover').toBe(false)
    for (const [document, photo] of [[html, 'home-cover-626'],
      [await (await get('/introduction/')).text(), 'home-avatar-690']]) {
      const $ = load(document)
      expect($('img')).toHaveLength(1)
      expect($('picture source').first().attr('srcset')).toContain('/plates/' + photo + '.webp')
      expect(document).not.toContain('home-upstream')
      expect($('script[src="/reader.js"][defer]')).toHaveLength(1)
    }
    expect(await (await get('/reader.js')).text()).toBe(readFileSync('public/reader.js', 'utf8'))
    expect(siteDigest('site')).toBe(approved)
    const { files, redirects } = readRoutes('site')
    expect(files.size + 1).toBe(2178) // _redirects is configuration, never a download.
    expect(redirects.size).toBe(8)
    checkLinks('site')
    for (const [path, destination] of redirects) {
      const response = await get(path)
      expect(response.status).toBe(301)
      expect(response.headers.get('location')).toBe(destination)
    }
    const photo = [...files.keys()].find((path) => path.endsWith('.webp'))
    expect(photo).toBeDefined()
    for (const [path, file] of files) {
      if (!file.endsWith('.html') && path !== photo) continue
      const response = await get(path)
      expect(response.status).toBe(path === '/404.html' ? 404 : 200)
      if (file.endsWith('.html')) {
        const document = readFileSync(file, 'utf8')
        expect(document.includes('Free to read here for personal use.'), path).toBe(path === '/')
      }
      expect(readFileSync(file).equals(Buffer.from(await response.arrayBuffer())), path).toBe(true)
    }
    expect((await get('/_redirects')).status).toBe(404)
  } finally {
    server.kill()
  }
}, 45000)

test('accepts shared reviewed fonts and rejects extra or replaced pictures even after a revert', async () => {
  const work = mkdtempDisposableSync('build/static-history-')
  const root = work.path
  const site = join(root, 'site')
  const git = (...args: string[]) => execFileSync('git', [
    '-c', 'user.name=Example Reader', '-c', 'user.email=reader@example.invalid',
    '-c', 'commit.gpgSign=false', '-c', 'core.autocrlf=true', ...args,
  ], { cwd: root, encoding: 'utf8', stdio: 'pipe' }).trim()
  const commit = () => {
    git('add', '-A')
    git('commit', '-qm', 'Test reader')
    return git('rev-parse', 'HEAD')
  }
  try {
    git('init', '-q', '-b', 'extra')
    git('remote', 'add', 'origin', 'https://github.com/davidjbclark/peter-conridge.git')
    cpSync('public/fonts', join(root, 'public/fonts'), { recursive: true })
    const base = commit()
    git('update-ref', 'refs/remotes/origin/main', base)
    mkdirSync(site)
    const extra = join(site, 'notes.txt')
    writeFileSync(extra, 'Unreviewed notes')
    commit()
    unlinkSync(extra)
    const removed = commit()
    expect(() => inspectOutgoing(root, { base, head: removed, branch: 'extra' })).toThrow()

    git('switch', '-qc', 'reader', base)
    cpSync('.gitattributes', join(root, '.gitattributes'))
    cpSync('site', site, { recursive: true })
    const head = commit()
    expect(inspectOutgoing(root, { base, head, branch: 'reader' }).commits).toBe(1)

    // A topic forked after publication, then removed the book and restored
    // it by merging a newer main. Its fork point is outside the outgoing range.
    const published = git('rev-parse', head + '^{tree}')
    const before = git('rev-parse', base + '^{tree}')
    const main = git('commit-tree', published, '-p', head, '-m', 'Advance main')
    const deleted = git('commit-tree', before, '-p', head, '-m', 'Remove website on topic')
    const merge = git('commit-tree', published, '-p', deleted, '-p', main, '-m', 'Merge main')
    git('update-ref', 'refs/remotes/origin/main', main, base)
    git('update-ref', 'refs/heads/reader', merge, head)
    expect(git('status', '--porcelain')).toBe('')
    expect(() => inspectOutgoing(root, { base: main, head: merge, branch: 'reader' })).toThrow()
    git('update-ref', 'refs/heads/reader', head, merge)
    git('update-ref', 'refs/remotes/origin/main', base, main)

    const checker = '../scripts/static-edition.mjs'
    const { verifySite } = await import(/* @vite-ignore */ checker)
    expect(verifySite(site)).toBe(approved)

    const [first, second] = globSync('plates/*.webp', { cwd: site }).map((file) => join(site, file))
    const original = readFileSync(first)
    expect(original.equals(readFileSync(second))).toBe(false)
    cpSync(second, first)
    expect(() => verifySite(site)).toThrow()
    commit()
    writeFileSync(first, original)
    const restored = commit()
    expect(siteDigest(site)).toBe(approved)
    expect(() => inspectOutgoing(root, { base, head: restored, branch: 'reader' })).toThrow()

    unlinkSync(first)
    expect(() => verifySite(site)).toThrow()
    const linked = join(root, 'linked.webp')
    writeFileSync(linked, original)
    linkSync(linked, first)
    expect(() => verifySite(site)).toThrow()
    unlinkSync(first)
    writeFileSync(first, original)
    writeFileSync(extra, 'Unreviewed notes')
    expect(() => verifySite(site)).toThrow()
  } finally {
    work.remove()
  }
}, 120000)
