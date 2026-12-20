import { cpSync, mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { load } from 'cheerio'
import { expect, test } from 'vitest'

const checker = '../scripts/check-links.mjs'
const preview = 'build/preview'

test('refuses speculative downloads of other pages and their photographs', async () => {
  const { checkLinks } = await import(/* @vite-ignore */ checker)
  const copy = mkdtempDisposableSync('build/preload-')
  try {
    cpSync(preview, copy.path, { recursive: true })
    const file = join(copy.path, 'index.html')
    const original = readFileSync(file, 'utf8')
    expect(() => checkLinks(copy.path)).not.toThrow()
    for (const hint of [
      '<link rel="preload" as="image" href="/sample/cottage.svg">',
      '<link rel="prefetch" href="/chapter/12/">',
      '<link rel="modulepreload" href="/chapter/1/">',
    ]) {
      const cover = load(original)
      cover('head').append(hint)
      writeFileSync(file, cover.html())
      expect(() => checkLinks(copy.path)).toThrow(/preload|prefetch/i)
    }
  } finally {
    copy.remove()
  }
})

const documentRequest = { path: '/', type: 'document', headerBytes: 200, bodyBytes: 500 }
const photo = { path: '/sample/cottage.svg', type: 'image', headerBytes: 100, bodyBytes: 1000 }

test('rejects an unrelated photograph or chapter fetched without a preload hint', async () => {
  const { checkLinks } = await import(/* @vite-ignore */ checker)
  for (const extra of [photo, { ...documentRequest, path: '/chapter/12/' }]) {
    const requests = [documentRequest, extra]
    expect(() => checkLinks(preview, { path: '/', requests })).toThrow(/unrelated/i)
  }
})

test('counts response headers and every transfer up to exactly 1000000 bytes', async () => {
  const { checkLinks } = await import(/* @vite-ignore */ checker)
  const path = '/chapter/12/'
  for (const offset of [-1, 0, 1]) {
    const requests = [
      { ...documentRequest, path }, photo, { ...photo, bodyBytes: 998100 + offset },
    ]
    const verify = () => checkLinks(preview, { path, requests })
    if (offset > 0) expect(verify).toThrow(/1000000/)
    else expect(verify).not.toThrow()
  }
})

test('counts compressed script bodies up to exactly 50000 bytes', async () => {
  const { checkLinks } = await import(/* @vite-ignore */ checker)
  const script = { path: '/app.js', type: 'script', headerBytes: 150, bodyBytes: 25000 }
  for (const offset of [-1, 0, 1]) {
    const requests = [documentRequest, script, { ...script, bodyBytes: 25000 + offset }]
    const verify = () => checkLinks(preview, { path: '/', requests })
    if (offset > 0) expect(verify).toThrow(/50000/)
    else expect(verify).not.toThrow()
  }
})
