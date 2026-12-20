import { globSync, readFileSync } from 'node:fs'
import { load } from 'cheerio'
import { expect, test } from 'vitest'

const preview = 'build/preview'
const sections = [
  { href: '/introduction/', title: 'Introduction' },
  ...Array.from({ length: 18 }, (_, i) => ({
    href: `/chapter/${i + 1}/`,
    title: `Chapter ${i + 1}`,
  })),
  { href: '/references/', title: 'References' },
  { href: '/illustrations/', title: 'Illustrations' },
]

function page(href: string) {
  return load(readFileSync(`${preview}${href}index.html`, 'utf8'))
}

function checkReadingOrder() {
  const routes = globSync('**/index.html', { cwd: preview })
    .map((file) => '/' + file.replaceAll('\\', '/').replace(/index\.html$/, ''))
    .filter((href) => /^\/(introduction|chapter|references|illustrations)\//.test(href))
  expect(routes, 'generated book sections').toHaveLength(sections.length)
  expect(routes.sort()).toEqual(sections.map(({ href }) => href).sort())

  const contents = page('/contents/')
  const links = contents('main ol a').toArray().map((link) => ({
    href: contents(link).attr('href'),
    title: contents(link).text().trim(),
  }))
  expect(links).toEqual(sections)

  const ids = new Set<string>()
  for (const [i, { href, title }] of sections.entries()) {
    const $ = page(href)
    expect($('body').text()).toMatch(/sample edition/i)
    expect($('article').attr('id')).toBe(href.slice(1, -1).replace('/', '-'))
    expect($('h1').text().trim()).toBe(title)
    expect($('title').text()).toContain(title)
    expect($('title').text()).toContain('The Meeting of the Waters')
    expect($('a[rel="prev"]').attr('href')).toBe(sections[i - 1]?.href)
    expect($('a[rel="next"]').attr('href')).toBe(sections[i + 1]?.href)

    const blocks = $('article').children('p, h2, pre, blockquote, figure, ol')
    expect(blocks.length, href).toBeGreaterThan(0)
    for (const block of blocks) {
      const id = $(block).attr('id') ?? ''
      expect(id, href).toMatch(/^\S+$/)
      expect(ids.has(id), `duplicate block ${id}`).toBe(false)
      ids.add(id)
    }
  }
}

function checkText() {
  const chapter = page('/chapter/1/')
  const prose = chapter('article > p').text()
  expect(prose.length).toBeGreaterThan(1200)
  expect(prose).toContain('<bend> & <pool>')
  expect(chapter('bend, pool')).toHaveLength(0)
  expect(chapter('article p em').text()).toContain('upstream')
  expect(chapter('article h2').text()).toContain('The ferry ledger')
  expect(chapter('article pre').text().trim()).toContain('Reeds in the wind,\na crease in the tide.')
  expect(chapter('blockquote').text()).toContain('Every crossing begins ashore.')
  expect(chapter('blockquote cite').text()).toContain('A ferryman’s notebook')

  for (const href of ['/references/', '/illustrations/']) {
    const $ = page(href)
    expect($('article h2').toArray().map((h) => $(h).text().trim())).toEqual(['Chapter 1', 'Chapter 12'])
    const groups = $('article ol').toArray()
    expect(groups.map((ol) => Number($(ol).attr('start') ?? 1))).toEqual([1, 3])
    expect(groups.map((ol) => $(ol).children('li').length)).toEqual([2, 2])
    for (const item of $('article li')) expect($(item).text().trim()).not.toBe('')
  }
}

function checkPictures() {
  const $ = page('/chapter/12/')
  const figures = $('article figure').toArray()
  expect(figures.length).toBeGreaterThanOrEqual(8)
  expect($('figure + p + figure').length).toBeGreaterThan(0)
  expect(figures.some((figure) => $(figure).find('figcaption').text().length > 160)).toBe(true)
  const sources = figures.map((figure) => {
    const image = $(figure).find('img')
    expect(image).toHaveLength(1)
    expect(image.attr('alt')).toMatch(/\S/)
    const src = image.attr('src') ?? ''
    expect(src).toMatch(/^\/(?!\/)[a-zA-Z0-9_/-]+\.[a-z]+$/)
    return src
  })
  const unique = new Set(sources)
  expect(unique.size).toBeGreaterThanOrEqual(3)
  expect(unique.size).toBeLessThan(sources.length)
  const assets = [...unique].map((src) => readFileSync(preview + src, 'utf8'))
  expect(assets.some((svg) => /<mask\b/.test(svg) && /mask="url\(#/.test(svg))).toBe(true)
}

test('renders 21 ordered sections with stable blocks and rejects invalid book data', async () => {
  checkReadingOrder()
  checkText()
  checkPictures()

  // Exercise the same validator as the build, only after inspecting its public output.
  const modulePath = '../src/book.ts'
  const { sample, validateBook } = await import(/* @vite-ignore */ modulePath)
  expect(() => validateBook(sample)).not.toThrow()

  // Each occurrence keeps its own ID, even when two placements share a picture.
  const images = new Map<string, string>()
  for (const image of sample.images) images.set(image.id, image.src)
  for (const [i, { href }] of sections.entries()) {
    const $ = page(href)
    for (const block of sample.sections[i].blocks) {
      const element = $(`article [id="${block.id}"]`)
      expect(element, block.id).toHaveLength(1)
      if (block.type === 'figure') {
        expect(images.has(block.image)).toBe(true)
        expect(element.find('img').attr('src'), block.id).toBe(images.get(block.image))
      }
    }
  }

  function rejects(change: (book: typeof sample) => void, reason: RegExp) {
    const copy = structuredClone(sample)
    change(copy)
    expect(() => validateBook(copy)).toThrow(reason)
  }

  rejects(({ sections }) => sections.pop(), /section/i)
  rejects(({ sections }) => { sections[2] = sections[1] }, /section/i)
  rejects(({ sections }) => { [sections[9], sections[10]] = [sections[10], sections[9]] }, /section/i)
  rejects(({ sections }) => { sections[1].title = '<script></script>' }, /markup|title/i)
  rejects(({ sections }) => { sections[1].blocks[0].type = 'html' }, /block|type/i)
  rejects(({ sections }) => {
    const blocks = sections[12].blocks
    blocks[1].id = blocks[0].id
  }, /block|duplicate/i)
  rejects(({ sections }) => {
    const figure = sections[12].blocks.find((block: { type: string }) => block.type === 'figure')
    figure.image = 'missing-image'
  }, /figure|image/i)
  const badPaths = ['https://example.invalid/a.svg', '//example.invalid/a.svg', '../outside.svg', '..\\outside.svg']
  for (const src of badPaths) {
    rejects(({ images }) => { images[0].src = src }, /image|asset|path/i)
  }
})
