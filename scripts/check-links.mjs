import { readFileSync } from 'node:fs'
import { load } from 'cheerio'
import { readRoutes } from './routes.mjs'
import { checkHints, checkTransfers, pagePictures } from './transfer-budget.mjs'
import { compareCover, compareSection, siteDigest } from './rendered-edition.mjs'

export function checkLinks(root, view, baseline) {
  const { files, redirects } = readRoutes(root)
  const pages = new Map()
  for (const [path, file] of files) {
    if (file.endsWith('.html')) pages.set(path, load(readFileSync(file, 'utf8')))
  }

  if (view !== undefined && !pages.has(view?.path)) throw new Error('Unknown measured page')
  let totals
  for (const [path, $] of pages) {
    const base = new URL(path, 'https://preview.invalid')
    const pictures = pagePictures($, base)
    for (const candidate of pictures) {
      if (!files.has(candidate)) throw new Error('Missing picture candidate')
    }
    checkHints($, base, pictures)
    if (view?.path === path) totals = checkTransfers($, pictures, view)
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
  if (baseline) {
    if (baseline.frontispiece !== undefined) compareCover(pages.get('/'), baseline)
    for (const section of baseline.sections) {
      const $ = pages.get('/' + section.id.replace('chapter-', 'chapter/') + '/')
      if (!$) throw new Error('Missing rendered section')
      compareSection($, section, baseline.images)
    }
    if (baseline.reference && siteDigest(root) !== siteDigest(baseline.reference)) {
      throw new Error('Edition output changed')
    }
  }
  return totals
}

if (import.meta.main) checkLinks('build/preview')
