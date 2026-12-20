import { readFileSync } from 'node:fs'
import { Agent, get } from 'node:https'
import { extname, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { load } from 'cheerio'
import { checkLinks } from './check-links.mjs'
import { receipt } from './edition-proof.mjs'
import { repository } from './outgoing-history.mjs'
import { readRoutes } from './routes.mjs'
import { readEvidence } from './trusted-build.mjs'

const sections = ['/introduction/', ...Array.from({ length: 18 }, (_, i) => `/chapter/${i + 1}/`),
  '/references/', '/illustrations/']
const types = {
  '.html': 'text/html', '.css': 'text/css', '.webp': 'image/webp', '.js': 'text/javascript',
  '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.txt': 'text/plain',
}

function requireMatch(ok) {
  if (!ok) throw new Error('Release evidence or rehearsal differs from the verified edition')
}

function verified(root) {
  const site = join(root, 'site')
  const record = readEvidence(join(root, 'receipt.json'))
  requireMatch(typeof record.run === 'string' && record.run.trim() &&
    typeof record.code === 'string' && typeof record.content === 'string')
  // Replay every receipt check, including a new digest of the current files.
  receipt(site, record, record)
  checkLinks(site)
  const { files, redirects } = readRoutes(site)
  requireMatch(['/contents/', ...sections].every((path) => files.has(path)))
  for (const [from, to] of [['books', '/contents/'], ['about', sections[0]],
    ['the-meeting-of-the-waters', sections[1]], ['blog', '/']]) {
    requireMatch(redirects.get('/' + from) === to && redirects.get('/' + from + '/') === to)
  }
  requireMatch(redirects.size === 8)
  const { code, content, digest } = record
  return { code, content, digest }
}

// The two records describe decisions made by people. A successful build,
// verification, or merge cannot supply either decision.
export function checkRelease(root, decision) {
  const identity = verified(root)
  const { permissions, approval } = decision ?? {}
  const matches = (record) => Object.entries(identity).every(([key, value]) => record?.[key] === value)
  if (!matches(permissions) || typeof permissions.reviewer !== 'string' || !permissions.reviewer.trim() ||
      permissions.text !== true || permissions.pictures !== true || permissions.thirdParty !== true ||
      !matches(approval) || approval.owner !== repository.split('/')[0] || approval.publish !== true) {
    throw new Error('Missing or mismatched permissions or owner approval')
  }
  return identity
}

// Rehearsal only. The caller supplies ports and a test certificate, never
// a hostname. Do not follow redirects or send the test marker to readers.
function request(agent, port, path, access, limit) {
  return new Promise((resolve, reject) => {
    const headers = access ? { 'x-rehearsal-access': access } : {}
    get({ hostname: '127.0.0.1', port, path, headers, agent, rejectUnauthorized: true,
      signal: AbortSignal.timeout(5000) }, (res) => {
      const chunks = []
      let size = 0
      res.on('error', reject)
      res.on('data', (chunk) => {
        size += chunk.length
        if (size > limit) res.destroy(new Error('Unexpected response body'))
        else chunks.push(chunk)
      })
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }))
    }).on('error', reject)
  })
}

function readingLinks(path, body) {
  const $ = load(body)
  const links = $('a[href]').toArray().map((link) => $(link).attr('href'))
  if (path === '/') {
    requireMatch(links.includes('/contents/') && links.includes(sections[0]))
  } else if (path === '/contents/') {
    requireMatch(isDeepStrictEqual(links.filter((link) => sections.includes(link)), sections))
  } else if (path === sections.at(-1)) {
    requireMatch(links.includes('/contents/') && links.includes('/'))
  } else if (sections.includes(path)) {
    requireMatch($('article').length === 1 && $('a[rel="next"]').length === 1 &&
      $('a[rel="next"]').attr('href') === sections[sections.indexOf(path) + 1])
  }
}

async function inspectHost(host, root, restricted) {
  const { files, redirects } = readRoutes(join(root, 'site'))
  const port = restricted ? host.restricted : host.public
  const agent = new Agent({ ca: host.ca, keepAlive: true, maxSockets: 1 })
  try {
    const paths = new Set(['/', '/contents/', ...sections, ...files.keys(), ...redirects.keys(),
      '/unknown-place/', '/chapter/0/', '/chapter/19/', '/receipt.json', '/stage.json', '/_redirects'])
    for (const path of paths) {
      if (restricted) {
        const denied = await request(agent, port, path, undefined, 0)
        requireMatch(denied.status === 403 && !denied.headers.location)
      }
      const file = files.get(path) ?? files.get('/404.html')
      const redirect = redirects.get(path)
      const expected = redirect ? Buffer.alloc(0) : readFileSync(file)
      const response = await request(agent, port, path, restricted ? host.access : undefined, expected.length)
      requireMatch(response.body.equals(expected) && response.headers.location === redirect)
      if (redirect) {
        requireMatch(response.status === 301)
        continue
      }
      requireMatch(response.status === (files.has(path) ? 200 : 404))
      const type = types[extname(file)]
      requireMatch(type && response.headers['content-type']?.split(';')[0] === type)
      if (type === 'text/html') readingLinks(path, response.body)
    }
  } finally {
    agent.destroy()
  }
}

// Each disposable host retains its last distinct, verified edition. Paths
// alone cannot distinguish a repeat from a genuinely different release.
const predecessors = new WeakMap()
const switching = new WeakSet()

export async function rehearse(host, candidate, decision) {
  requireMatch(host && typeof host === 'object' && !switching.has(host))
  switching.add(host)
  try {
    return await switchFixture(host, candidate, decision)
  } finally {
    switching.delete(host)
  }
}

// Only the in-memory pointer used by the disposable HTTPS fixture changes.
// Both directories stay intact. No remote deployment adapter is provided.
async function switchFixture(host, candidate, decision) {
  const identity = checkRelease(candidate, decision)
  const current = host.current
  const active = verified(current)
  const previous = active.digest === identity.digest ? predecessors.get(host) : { root: current, identity: active }
  requireMatch(previous && previous.identity.digest !== identity.digest)
  function checkPrevious() {
    requireMatch(isDeepStrictEqual(previous.identity, verified(previous.root)))
  }
  checkPrevious()
  requireMatch([host.restricted, host.public].every((port) => Number.isInteger(port) && port > 0 && port <= 65535) &&
    host.public !== host.restricted && Buffer.isBuffer(host.ca) && typeof host.access === 'string' && host.access.trim())
  await inspectHost(host, candidate, true)
  requireMatch(isDeepStrictEqual(identity, checkRelease(candidate, decision)))
  requireMatch(host.current === current && isDeepStrictEqual(active, verified(current)))
  checkPrevious()
  host.current = candidate
  try {
    await inspectHost(host, candidate, false)
    requireMatch(host.current === candidate && isDeepStrictEqual(identity, checkRelease(candidate, decision)))
    checkPrevious()
  } catch {
    checkPrevious()
    host.current = previous.root
    await inspectHost(host, previous.root, false)
    checkPrevious()
    throw new Error('Rehearsal failed. Previous edition restored and rechecked.')
  }
  predecessors.set(host, previous)
  return identity
}
