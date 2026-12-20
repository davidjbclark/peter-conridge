import { globSync, readFileSync } from 'node:fs'
import { load } from 'cheerio'
import { expect, test } from 'vitest'

function page(path: string) {
  const html = readFileSync(path, 'utf8')
  expect(html).not.toMatch(/amazonaws\.com|\bs3:\/\/|\.pdf\b|application\/pdf/i)
  const $ = load(html)
  $('script, style, template, [hidden], [aria-hidden="true"]').remove()
  return (selector: string) => $(selector).text().replace(/\s+/g, ' ')
}

test('renders a readable static sample without PDFs or AWS', () => {
  const cover = page('build/preview/index.html')
  expect(cover('h1')).toContain('The Meeting of the Waters')
  expect(cover('body')).toMatch(/Sample edition/i)
  expect(cover('body')).toMatch(/Peter Conridge/i)

  const paragraphs = globSync('build/preview/**/*.html').map((path) => page(path)('p'))
  expect(paragraphs.join(' ')).toContain('A paper boat drifted beneath the willow.')
})
