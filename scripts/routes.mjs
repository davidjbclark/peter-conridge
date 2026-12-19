import { globSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

// Only files in the generated site can be requested. Directory indexes are
// addressed by their reading URLs, including the trailing slash.
export function readRoutes(root) {
  const files = new Map()
  for (const entry of globSync('**/*', { cwd: root, withFileTypes: true })) {
    if (!entry.isFile() || entry.name === '_redirects') continue
    const file = join(entry.parentPath, entry.name)
    const path = '/' + relative(root, file).replaceAll('\\', '/')
    files.set(path.replace(/\/index\.html$/, '/'), file)
  }
  if (!files.has('/') || !files.has('/404.html')) throw new Error('Missing cover or 404 page')

  // The host file uses only exact, one-hop permanent redirects to real pages.
  const redirects = new Map()
  const rules = readFileSync(join(root, '_redirects'), 'utf8').trim().split(/\r?\n/)
  for (const rule of rules) {
    const match = rule.match(/^(\/[a-z0-9-]+\/?)\s+(\/(?:[a-z0-9-]+\/)*)\s+301$/)
    if (!match) throw new Error(`Unsupported redirect: ${rule}`)
    const [, from, to] = match
    if (files.has(from) || redirects.has(from) || !files.has(to)) {
      throw new Error(`Conflicting or broken redirect: ${rule}`)
    }
    redirects.set(from, to)
  }
  return { files, redirects }
}
