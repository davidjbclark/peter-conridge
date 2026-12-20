import { cpSync, mkdirSync, mkdtempDisposableSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { expect, test } from 'vitest'

const section = {
  id: 'chapter-12', title: 'Chapter 12', blocks: [
    { id: 'heading', type: 'heading', text: 'The timber landing.' },
    { id: 'line', type: 'paragraph', runs: ['A ', { em: 'green' }, ' boat.'] },
    { id: 'view', type: 'figure', image: 'boat', caption: 'After rain.', credit: 'Nell.' },
    { id: 'song', type: 'verse', lines: ['Green leaves,', 'two clouds.'] },
    { id: 'sketch', type: 'figure', image: 'cloud' },
    { id: 'source', type: 'quote', text: 'Still water.', cite: 'A notebook.' },
    { id: 'entries', type: 'list', start: 1, items: ['One.', 'Two.'] },
  ],
}
const pictures = ['boat', 'cloud'].map((id) => ({ id, width: 600, height: 400, alt: 'A ' + id + '.' }))
const article = `<article id="chapter-12">
  <h1 id="heading">The timber landing.</h1>
  <p id="line">A <em>green</em> boat.</p>
  <figure id="view"><picture><img width="600" height="400" alt="A boat." src="/plates/boat-small.jpg"></picture>
    <a href="/plates/boat-large.jpg">View larger picture</a>
    <figcaption>After rain. <span class="credit">Nell.</span></figcaption></figure>
  <pre id="song">Green leaves,\ntwo clouds.</pre>
  <figure id="sketch"><picture><img width="600" height="400" alt="A cloud." src="/plates/cloud-small.jpg"></picture></figure>
  <blockquote id="source"><p>Still water.</p><cite>A notebook.</cite></blockquote>
  <ol id="entries" start="1"><li>One.</li><li>Two.</li></ol>
</article>`

async function fixture(parent: string) {
  const site = join(parent, 'site')
  const reference = join(parent, 'reference')
  const chapter = join(site, 'chapter/12/index.html')
  mkdirSync(join(site, 'chapter/12'), { recursive: true })
  mkdirSync(join(site, 'plates'))
  writeFileSync(chapter, article)
  writeFileSync(join(site, 'index.html'), '<a href="/chapter/12/">Chapter 12</a>')
  writeFileSync(join(site, '404.html'), '<a href="/">Home</a>')
  writeFileSync(join(site, '_redirects'), '/start / 301\n')
  for (const { id } of pictures) {
    const photo = sharp({ create: { width: 600, height: 400, channels: 3, background: id === 'boat' ? 'green' : 'blue' } })
    await photo.jpeg().toFile(join(site, 'plates', id + '-large.jpg'))
    await photo.resize(300).jpeg().toFile(join(site, 'plates', id + '-small.jpg'))
  }
  cpSync(site, reference, { recursive: true })
  // Exercise the actual existing output gate until the stronger checker exists.
  const links = '../scripts/check-links.mjs'
  const { checkLinks } = await import(/* @vite-ignore */ links)
  return { site, reference, chapter, checkLinks }
}

const proof = '../scripts/edition-proof.mjs'

test('compares ordered text, emphasis, verse, list numbering, citations and picture placements', async () => {
  const dir = mkdtempDisposableSync(join(tmpdir(), 'article-'))
  try {
    const { site, chapter, checkLinks } = await fixture(dir.path)
    const verify = () => checkLinks(site, undefined, { sections: [section], images: pictures })
    expect(verify).not.toThrow()
    for (const changed of [
      article.replace('green', 'golden'),
      article.replace('<em>green</em>', 'green'),
      article.replace('leaves,\n', 'leaves, '),
      article.replace('start="1"', 'start="2"'),
      article.replace('<ol ', '<ol reversed '),
      article.replace('<li>Two.', '<li value="99">Two.'),
      article.replace('One.</li><li>Two.', 'Two.</li><li>One.'),
      article.replace('Nell.', 'Another artist.'),
      article.replace('A notebook.', 'A diary.'),
      article.replace('boat-small.jpg', 'cloud-small.jpg').replace('A cloud." src="/plates/cloud', 'A cloud." src="/plates/boat'),
      article.replace('A boat.', 'Another view.'),
      article.replace('<p id="line">', '<p>Unexpected.</p><p id="line">'),
      article.replace('<p id="line"', '<p hidden id="line"'),
      article.replace('<article ', '<article aria-hidden="true" '),
      article.replace('<h1 ', '<h1 style="display: none" '),
      article.replace('<em>', '<em aria-hidden="true">'),
      article.replace('<li>', '<li hidden>'),
      article.replace('<cite>', '<cite style="visibility: hidden">'),
      article.replace('<figure ', '<figure hidden '),
      article.replace('class="credit"', 'class="credit" aria-hidden="true"'),
      article.replace('<pre ', '<pre style="opacity: 0" '),
      article.replace('<li>', 'Extra words.<li>'),
      article.replace('<blockquote id="source">', '<blockquote id="source">Extra words.'),
      article.replace('<picture>', 'Extra words.<picture>'),
      article.replace('<picture>', '<picture>Extra words.'),
      article.replace('</figcaption>', '</figcaption><span>Nell.</span>'),
      article.replace('</figure>', '<a href="/plates/boat-large.jpg">View larger picture</a></figure>'),
      article.replace('timber', '<em>timber</em>'),
      article.replace('green', '<strong>green</strong>'),
      article.replace('Green leaves,', '<em>Green leaves,</em>'),
      article.replace('Still water.', '<em>Still water.</em>'),
      article.replace('One.', '<em>One.</em>'),
      article.replace('After rain.', '<em>After rain.</em>'),
      article.replace('Nell.', '<em>Nell.</em>'),
    ]) {
      expect(changed).not.toBe(article)
      writeFileSync(chapter, changed)
      expect.soft(verify).toThrow(/rendered|edition/i)
    }
    writeFileSync(chapter, article)
    for (const { id } of pictures) {
      await sharp(join(site, 'plates', id + '-large.jpg')).webp().toFile(join(site, 'plates', id + '-600.webp'))
    }
    const cover = `<figure class="frontispiece"><picture>
      <source type="image/webp" srcset="/plates/boat-600.webp 600w" sizes="100vw">
      <img width="600" height="400" alt="A boat." src="/plates/boat-large.jpg">
      </picture><figcaption>Frontispiece</figcaption></figure>`
    const index = join(site, 'index.html')
    const checkCover = () => checkLinks(site, undefined, { sections: [section], images: pictures, frontispiece: 'boat' })
    writeFileSync(index, cover)
    expect(checkCover).not.toThrow()
    for (const changed of [
      cover.replaceAll('boat', 'cloud'),
      cover.replace('boat-large.jpg', 'cloud-large.jpg'),
      cover.replace('boat-600.webp', 'cloud-600.webp'),
      cover.replace('A boat.', 'A cloud.'),
      cover.replace('width="600"', 'width="300"'),
      cover.replace('height="400"', 'height="200"'),
    ]) {
      expect(changed).not.toBe(cover)
      writeFileSync(index, changed)
      expect.soft(checkCover).toThrow(/rendered|edition|frontispiece/i)
    }
  } finally {
    dir.remove()
  }
})

test('rejects swapped image bytes, metadata, unexpected files and changed routing on a staged copy', async () => {
  const dir = mkdtempDisposableSync(join(tmpdir(), 'output-'))
  try {
    const { site, reference, checkLinks } = await fixture(dir.path)
    const verify = () => checkLinks(site, undefined, { sections: [section], images: pictures, reference })
    expect(verify).not.toThrow()
    const boat = join(site, 'plates/boat-small.jpg')
    const cloud = join(site, 'plates/cloud-small.jpg')
    const a = readFileSync(boat)
    const b = readFileSync(cloud)
    writeFileSync(boat, b)
    writeFileSync(cloud, a)
    expect(verify).toThrow(/output|asset|picture/i)
    writeFileSync(cloud, b)
    writeFileSync(boat, await sharp(a).withExif({ IFD0: { Artist: 'Synthetic detail' } }).jpeg().toBuffer())
    expect(verify).toThrow()
    writeFileSync(boat, a)
    expect(verify).not.toThrow()
    for (const name of ['.env', 'backup.pdf', 'sample.svg', 'plates/extra.jpg', 'index.html.map', 'extra.css']) {
      writeFileSync(join(site, name), 'Never publish this synthetic file')
      expect(verify).toThrow()
      unlinkSync(join(site, name))
    }
    writeFileSync(join(site, '_redirects'), '/start /chapter/12/ 301\n')
    expect(verify).toThrow()
  } finally {
    dir.remove()
  }
})

test('issues a private receipt only for reviewed unchanged bytes and complete fresh real reader evidence', async () => {
  const dir = mkdtempDisposableSync(join(tmpdir(), 'receipt-'))
  try {
    const { site, reference, checkLinks } = await fixture(dir.path)
    writeFileSync(join(site, 'index.html'), '<p>Sample edition</p>')
    expect(() => checkLinks(site, undefined, { sections: [section], images: pictures, reference })).toThrow()
    cpSync(join(reference, 'index.html'), join(site, 'index.html'))
    const { siteDigest, receipt } = await import(/* @vite-ignore */ proof)
    const digest = siteDigest(site)
    expect(digest).toMatch(/^[0-9a-f]{64}$/)
    const index = join(site, 'index.html')
    const html = readFileSync(index, 'utf8')
    for (const script of ['<script>run()</script>', '<script src="/other.js"></script>',
      '<script src="/reader.js" defer></script><script>run()</script>']) {
      writeFileSync(index, html + script)
      expect(() => siteDigest(site)).toThrow()
    }
    writeFileSync(index, html)
    const reader = join(site, 'reader.js')
    writeFileSync(reader, 'unreviewed()')
    expect(() => siteDigest(site)).toThrow()
    unlinkSync(reader)
    const identity = { code: 'a'.repeat(40), content: 'b'.repeat(40), digest }
    const target = { ...identity, kind: 'book', run: 'fresh-attempt' }
    const cases = ['reading', 'accessibility', 'zoom', 'layout', 'photos', 'rights']
    const checks = ['chromium', 'firefox', 'webkit'].flatMap((browser) => {
      const rows = cases.map((name) => ({ ...target, browser, name, status: 'passed' }))
      const cold = ['/', '/chapter/12/'].flatMap((path) => [390, 1440].flatMap((width) =>
        ['on', 'off'].map((mode) => ({ ...target, browser, name: `cold ${path} ${width} ${mode}`,
          status: 'passed', totalBytes: 749000, scriptBytes: 0 }))))
      return [...rows, ...cold]
    })
    const visual = { ...identity, reviewer: 'Synthetic reader', cover: true, chapters: true, pictures: true }
    const evidence = { checks, visual, disclosuresChecked: true }
    const verify = (changed = {}) => receipt(site, target, { ...evidence, ...changed })
    expect(() => verify({ checks: checks.filter((row) => row.name !== 'zoom') })).toThrow()
    for (const browser of ['chromium', 'firefox', 'webkit']) {
      expect(() => verify({ checks: checks.filter((row) => row.name !== 'zoom' || row.browser !== browser) })).toThrow()
    }
    expect(verify()).toMatchObject(identity)
    expect(() => receipt(site, { ...target, kind: 'proof' }, evidence)).toThrow()
    for (const change of [
      { visual: undefined }, { visual: null }, { visual: { ...visual, pictures: false } }, { visual: { ...visual, digest: 'stale' } },
      { disclosuresChecked: false }, { checks: [] }, { checks: checks.filter((row) => row.browser !== 'firefox') },
      { checks: checks.slice(1) }, { checks: [...checks, checks[0]] },
    ]) expect(() => verify(change)).toThrow()
    for (const change of [
      { status: 'skipped' }, { run: 'old' }, { code: 'stale' }, { content: 'other' },
      { digest: 'different' }, { totalBytes: 1_000_001 }, { scriptBytes: 50_001 },
    ]) expect(() => verify({ checks: [...checks.slice(0, -1), { ...checks.at(-1), ...change }] })).toThrow()
    writeFileSync(join(site, '404.html'), 'Changed after inspection')
    expect(verify).toThrow()
  } finally {
    dir.remove()
  }
})
