import { cpSync, mkdtempDisposableSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { load } from 'cheerio'
import { expect, test } from 'vitest'

test('ships a static error page and refuses a broken reading link', async () => {
  const preview = 'build/preview'
  expect(readdirSync(preview)).toContain('404.html')

  const checker = '../scripts/check-links.mjs'
  const { checkLinks } = await import(/* @vite-ignore */ checker)
  const copy = mkdtempDisposableSync('build/link-check-')
  try {
    cpSync(preview, copy.path, { recursive: true })
    expect(() => checkLinks(copy.path)).not.toThrow()
    const file = join(copy.path, 'contents/index.html')
    const $ = load(readFileSync(file, 'utf8'))
    const link = $('a[href="/chapter/10/"]')
    expect(link).toHaveLength(1)
    link.attr('href', '/chapter/99/')
    writeFileSync(file, $.html())
    expect(() => checkLinks(copy.path)).toThrow(/\/chapter\/99\//)
  } finally {
    copy.remove()
  }
})
