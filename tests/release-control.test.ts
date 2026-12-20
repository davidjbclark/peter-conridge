import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { cpSync, existsSync, mkdirSync, mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:https'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, extname, join } from 'node:path'
import sharp from 'sharp'
import { expect, test } from 'vitest'

const proof = '../scripts/edition-proof.mjs'
const controls = '../scripts/release-control.mjs'
const routes = '../scripts/routes.mjs'
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.css': 'text/css',
}

async function edition(parent: string, label: string) {
  const { siteDigest, receipt } = await import(/* @vite-ignore */ proof)
  const root = join(parent, label)
  const site = join(root, 'site')
  function put(path: string, data: string | Buffer) {
    mkdirSync(dirname(join(site, path)), { recursive: true })
    writeFileSync(join(site, path), data)
  }
  const pages = ['introduction', ...Array.from({ length: 18 }, (_, i) => 'chapter/' + (i + 1)), 'references', 'illustrations']
  const contents = '<a href="/contents/">Contents</a>'
  put('index.html', `<h1>${label}</h1><a href="/introduction/">Begin reading</a>${contents}`)
  put('contents/index.html', pages.map((path) => `<a href="/${path}/">${path}</a>`).join(''))
  put('404.html', '<h1>Unknown page</h1>' + contents)
  put('_redirects', readFileSync('public/_redirects'))
  put('_astro/reader.css', 'body{color:#173e35}')
  const photo = sharp({ create: { width: 40, height: 32, channels: 3, background: label === 'earlier' ? 'blue' : 'green' } })
  put('plates/river-40.webp', await photo.webp().toBuffer())
  put('plates/river-large.jpg', await photo.jpeg().toBuffer())
  for (const [i, path] of pages.entries()) {
    const next = pages[i + 1] ? `<a rel="next" href="/${pages[i + 1]}/">Next</a>` : '<a href="/">Cover</a>'
    const figure = '<picture><source type="image/webp" srcset="/plates/river-40.webp 40w">' +
      '<img src="/plates/river-large.jpg" alt="A synthetic view."></picture>'
    put(path + '/index.html', `<article><h1>${label} ${path}</h1>${i === 12 ? figure : ''}</article>${contents}${next}`)
  }
  const identity = { code: 'a'.repeat(40), content: (label === 'earlier' ? 'b' : 'c').repeat(40), digest: siteDigest(site) }
  const target = { ...identity, kind: 'book', run: randomUUID() }
  const names = ['reading', 'accessibility', 'zoom', 'layout', 'photos', 'rights']
  for (const path of ['/', '/chapter/12/']) for (const width of [390, 1440]) {
    names.push(`cold ${path} ${width} on`, `cold ${path} ${width} off`)
  }
  const checks = ['chromium', 'firefox', 'webkit'].flatMap((browser) => names.map((name) => ({
    ...target, browser, name, status: 'passed', totalBytes: 40000, scriptBytes: 0,
  })))
  const visual = { ...identity, reviewer: 'Synthetic reader', cover: true, chapters: true, pictures: true }
  const verified = receipt(site, target, { visual, checks, disclosuresChecked: true })
  writeFileSync(join(root, 'receipt.json'), JSON.stringify(verified))
  const permissions = { ...identity, reviewer: 'Synthetic editor', text: true, pictures: true, thirdParty: true }
  const approval = { ...identity, owner: 'davidjbclark', publish: true }
  // Before the switch gate exists, the strongest available check is T16's
  // private receipt. It should remain usable without any publication decision.
  const allow = existsSync('scripts/release-control.mjs')
    ? (await import(/* @vite-ignore */ controls)).checkRelease
    : (_root: string, _decision: unknown) => receipt(site, target, verified)
  return { root, site, verified, allow, permissions, approval }
}

test('keeps private verification separate from permission to switch these exact files', async () => {
  const dir = mkdtempDisposableSync(join(tmpdir(), 'edition-permissions-'))
  try {
    const { root, site, verified, allow, permissions, approval } = await edition(dir.path, 'later')
    expect(verified.kind).toBe('book')
    expect(() => allow(root, { permissions })).toThrow(/approval|permission/i)
    expect(() => allow(root, { approval })).toThrow(/approval|permission/i)
    const decision = { permissions, approval }
    expect(allow(root, decision)).toMatchObject({ digest: verified.digest })
    for (const wrong of [{ owner: 'another account' }, { publish: false }, { code: 'd'.repeat(40) },
      { content: 'e'.repeat(40) }, { digest: 'f'.repeat(64) }]) {
      expect(() => allow(root, { permissions, approval: { ...approval, ...wrong } })).toThrow()
    }
    for (const wrong of [{ reviewer: '' }, { text: false }, { pictures: false }, { thirdParty: false },
      { content: 'd'.repeat(40) }, { code: 'e'.repeat(40) }, { digest: 'f'.repeat(64) }]) {
      expect(() => allow(root, { permissions: { ...permissions, ...wrong }, approval })).toThrow()
    }
    const earlier = await edition(dir.path, 'earlier')
    expect(() => allow(earlier.root, decision)).toThrow()
    writeFileSync(join(site, 'index.html'), 'Replaced after approval')
    expect(() => allow(root, decision)).toThrow()
  } finally {
    dir.remove()
  }
})

async function hosts(parent: string, previous: string, candidate: string) {
  const { readRoutes } = await import(/* @vite-ignore */ routes)
  const key = join(parent, 'test.key')
  const cert = join(parent, 'test.crt')
  const openssl = process.platform === 'win32' ? 'C:/Program Files/Git/usr/bin/openssl.exe' : 'openssl'
  execFileSync(openssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=127.0.0.1',
    '-addext', 'subjectAltName=IP:127.0.0.1', '-keyout', key, '-out', cert], { stdio: 'pipe', timeout: 10000 })
  const duplicate = join(parent, 'identical-copy')
  cpSync(candidate, duplicate, { recursive: true })
  const data = new Map([previous, candidate, duplicate].map((root) => [root, readRoutes(join(root, 'site'))]))
  const events: string[] = []
  const host = { current: previous, access: randomUUID(), ca: readFileSync(cert), restricted: 0, public: 0 }
  let defect = ''
  const servers = [true, false].map((restricted) => createServer({ key: readFileSync(key), cert: host.ca }, (req, res) => {
    const root = restricted ? candidate : host.current
    const path = req.url!
    const marker = req.headers['x-rehearsal-access']
    const mode = restricted ? 'stage' : root === previous ? 'old' : 'new'
    events.push([mode, marker ? 'marked' : 'anonymous', path].join(' '))
    if (restricted && marker !== host.access && !(defect === 'leak' && path === '/plates/river-40.webp')) {
      res.writeHead(403).end()
      return
    }
    const { files, redirects } = data.get(root)!
    if (redirects.has(path)) {
      const wrong = restricted && defect === 'redirect' && path === '/books/'
      res.writeHead(301, { location: wrong ? '/' : redirects.get(path) }).end()
      return
    }
    const file = files.get(path) ?? files.get('/404.html')
    const wrongType = restricted && defect === 'type' && path === '/plates/river-large.jpg'
    const wrongBytes = restricted && defect === 'bytes' && path === '/chapter/12/'
    const broken = !restricted && root !== previous && defect === 'switch' && path === '/chapter/10/'
    const status = broken ? 503 : files.has(path) || (restricted && defect === 'missing') ? 200 : 404
    res.writeHead(status, { 'Content-Type': wrongType ? 'text/plain' : types[extname(file)] })
    res.end(wrongBytes ? 'Different text' : readFileSync(file))
  }))
  for (const [i, server] of servers.entries()) {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    host[i ? 'public' : 'restricted'] = (server.address() as AddressInfo).port
  }
  return {
    host, events, duplicate, breakAt: (name: string) => { defect = name },
    close: () => Promise.all(servers.map((server) => new Promise<void>((resolve) => {
      server.close(() => resolve())
      server.closeAllConnections()
    }))),
  }
}

test('rehearses restricted HTTPS, anonymous reading, rollback and repeat on a disposable host', async () => {
  const dir = mkdtempDisposableSync(join(tmpdir(), 'edition-host-'))
  try {
    const earlier = await edition(dir.path, 'earlier')
    const { root, allow, permissions, approval } = await edition(dir.path, 'later')
    expect(() => allow(root, { approval })).toThrow(/approval|permission/i)
    const { rehearse } = await import(/* @vite-ignore */ controls)
    const { host, events, duplicate, close, breakAt } = await hosts(dir.path, earlier.root, root)
    try {
      const run = () => rehearse(host, root, { permissions, approval })
      await expect(rehearse(host, root, { permissions })).rejects.toThrow()
      expect(events).toEqual([])
      for (const defect of ['leak', 'redirect', 'type', 'bytes', 'missing']) {
        breakAt(defect)
        await expect(run()).rejects.toThrow()
        expect(host.current).toBe(earlier.root)
        expect(events.some((event) => event.startsWith('new '))).toBe(false)
      }
      breakAt('switch')
      await expect(run()).rejects.toThrow(/restored/i)
      expect(host.current).toBe(earlier.root)
      const failure = events.lastIndexOf('new anonymous /chapter/10/')
      expect(failure).toBeGreaterThan(-1)
      expect(events.slice(failure)).toContain('old anonymous /')
      breakAt('')
      for (let i = 0; i < 2; i++) {
        events.length = 0
        await run()
        expect(host.current).toBe(root)
        for (const path of ['/', '/books/', '/the-meeting-of-the-waters', '/chapter/1/', '/chapter/10/',
          '/references/', '/illustrations/', '/plates/river-40.webp', '/plates/river-large.jpg', '/chapter/19/']) {
          expect(events).toContain('stage anonymous ' + path)
          expect(events).toContain('stage marked ' + path)
          expect(events).toContain('new anonymous ' + path)
        }
        expect(events.some((event) => event.startsWith('new marked'))).toBe(false)
      }
      await expect(rehearse(host, earlier.root, { permissions, approval })).rejects.toThrow()
      expect(host.current).toBe(root)
      for (const target of [root, duplicate]) {
        events.length = 0
        breakAt('switch')
        const message = await rehearse(host, target, { permissions, approval })
          .then(() => '', (error: Error) => error.message)
        expect.soft(message).toMatch(/restored/i)
        const failed = events.indexOf('new anonymous /chapter/10/')
        expect(failed).toBeGreaterThan(-1)
        expect.soft(host.current).toBe(earlier.root)
        expect.soft(events.slice(failed + 1)).toContain('old anonymous /chapter/10/')
        breakAt('')
        events.length = 0
        await run()
        expect(host.current).toBe(root)
        expect(events).toContain('new anonymous /chapter/10/')
      }
    } finally {
      await close()
    }
  } finally {
    dir.remove()
  }
}, 60000)
