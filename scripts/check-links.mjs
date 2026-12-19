import { readFileSync } from 'node:fs'
import { load } from 'cheerio'
import { readRoutes } from './routes.mjs'

export function checkLinks(root) {
  const { files, redirects } = readRoutes(root)
  const pages = new Map()
  for (const [path, file] of files) {
    if (file.endsWith('.html')) pages.set(path, load(readFileSync(file, 'utf8')))
  }

  for (const [path, $] of pages) {
    const base = new URL(path, 'https://preview.invalid')
    for (const node of $('[href], [src]')) {
      const link = $(node).attr('href') ?? $(node).attr('src')
      const url = new URL(link, base)
      const target = redirects.get(url.pathname) ?? url.pathname
      // A fragment on the error page stays at the requested, unknown address.
      const linksToErrorPage = target === '/404.html' && !(link.startsWith('#') && url.hash)
      if (!link.trim() || url.origin !== base.origin || !files.has(target) || linksToErrorPage) {
        throw new Error(`Broken link in ${path}: ${link}`)
      }
      if (url.hash && pages.has(target)) {
        const id = decodeURIComponent(url.hash.slice(1))
        const page = pages.get(target)
        if (!page('[id]').toArray().some((element) => page(element).attr('id') === id)) {
          throw new Error(`Missing anchor in ${path}: ${link}`)
        }
      }
    }
  }
}

if (import.meta.main) checkLinks('build/preview')
