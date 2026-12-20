import { cpSync, mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { load } from 'cheerio'
import { expect, test } from 'vitest'

const preview = 'build/preview'
const pages = ['contents', 'introduction', ...Array.from({ length: 18 }, (_, i) => 'chapter/' + (i + 1)),
  'references', 'illustrations']

function visible(path: string) {
  const $ = load(readFileSync(join(preview, path, 'index.html'), 'utf8'))
  $('script, template, style, [hidden], [aria-hidden="true"]').remove()
  return $
}

test('shows free personal reading terms and legal exceptions only on the cover', () => {
  const notice = visible('')('main ~ footer').text().replace(/\s+/g, ' ')
  expect(notice).toMatch(/free to read here for personal use/i)
  expect(notice).toMatch(/all other rights/i)
  expect(notice).toMatch(/respective rights holders/i)
  expect(notice).toMatch(/redistribut/i)
  expect(notice).toMatch(/commercial (re)?use/i)
  expect(notice).toMatch(/except where permitted by law/i)
  expect(notice).not.toMatch(/Creative Commons|software licen[cs]e/i)
  for (const path of pages) {
    const $ = visible(path)
    expect($('body').text(), path).toMatch(/Sample edition/i)
    expect($('body').text(), path).toMatch(/invented/i)
    expect($('footer'), path).toHaveLength(0)
  }
})

test('retains original credits with the right picture and separates software terms', () => {
  const $ = visible('chapter/12')
  const outward = $('#outward figcaption').text()
  expect(outward).toContain('The bridge on our outward walk.')
  expect(outward).toContain('Drawing by Nell.')
  expect($('#return figcaption').text().trim()).toBe('The same drawing, traced on the return journey.')
  expect(visible('chapter/1')('blockquote cite').text()).toContain('A ferryman’s notebook')
  expect(visible('references')('#sources-second').text()).toContain('Nell’s folded sketchbook, outward walk.')
  const terms = readFileSync('README.md', 'utf8').replace(/\s+/g, ' ')
  expect(terms).toMatch(/respective rights holders/i)
  expect(terms).toMatch(/no software licen[cs]e/i)
})

test('refuses disclosures in prose, metadata, alternatives, filenames and output bytes without echoing them', async () => {
  const detail = 'Residence at Candlewick Quay'
  const original = readFileSync(join(preview, 'chapter/12/index.html'), 'utf8')
  const checker = '../scripts/reading-rights.mjs'
  const { checkReadingRights } = await import(/* @vite-ignore */ checker)
  const copy = mkdtempDisposableSync('build/reading-')
  try {
    cpSync(preview, copy.path, { recursive: true })
    const verify = () => checkReadingRights(copy.path, [detail])
    expect(verify).not.toThrow()
    const cover = join(copy.path, 'index.html')
    const html = readFileSync(cover, 'utf8')
    writeFileSync(cover, html.replace('<footer>', '<footer hidden>'))
    expect(verify).toThrow(/personal reading notice/)
    writeFileSync(cover, html)
    const file = join(copy.path, 'chapter/12/index.html')
    const mutations = [
      original.replace('</article>', '<p>Residence at <em>Candlewick</em> Quay</p></article>'),
      original.replace('</head>', '<meta name="description" content="Residence at Candlewick&#32;Quay"></head>'),
      original.replace(/alt="[^"]+"/, `alt="${detail.toUpperCase()}"`),
    ]
    const refusal = /^Private detail in reader output$/
    for (const changed of mutations) {
      expect(changed).not.toBe(original)
      writeFileSync(file, changed)
      expect(verify).toThrow(refusal)
    }
    const variants = {
      'word joiner': '<p>Residence at Candle&#x2060;wick Quay</p>',
      'hidden aside': '<p>Residence at <span hidden>aside</span>Candlewick Quay</p>',
      'encoded link': `<a href="/contents/?note=${encodeURIComponent(detail)}">Contents</a>`,
    }
    for (const [kind, markup] of Object.entries(variants)) {
      writeFileSync(file, original.replace('</article>', markup + '</article>'))
      expect.soft(verify, kind).toThrow(refusal)
    }
    writeFileSync(file, original)
    expect(verify).not.toThrow()
    const sidecar = join(copy.path, 'plates', 'notes.bin')
    writeFileSync(sidecar, Buffer.concat([Buffer.from([0, 255]), Buffer.from(detail)]))
    expect(verify).toThrow(refusal)
    writeFileSync(sidecar, 'harmless')
    expect(verify).not.toThrow()
    writeFileSync(join(copy.path, detail + '.txt'), 'harmless')
    expect(verify).toThrow(refusal)
  } finally {
    copy.remove()
  }
})
