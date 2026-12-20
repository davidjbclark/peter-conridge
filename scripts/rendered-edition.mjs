import { createHash } from 'node:crypto'
import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

function same(actual, expected) {
  if (!isDeepStrictEqual(actual, expected)) throw new Error('Rendered edition differs from source')
}

function visibleMarkup($, root) {
  const hidden = '[hidden], [inert], [aria-hidden="true" i]'
  same(root.is(hidden) || root.parents(hidden).length > 0 || root.find(hidden).length > 0, false)
  // Only the picture sizing declarations are supplied by the renderer.
  for (const node of root.add(root.parents()).add(root.find('*')).filter('[style]')) {
    same(node.name, 'picture')
    same(/^--full:\d+px;--small:\d+px;--ratio:\d+\/\d+;aspect-ratio:var\(--ratio\);?$/.test($(node).attr('style').replace(/\s/g, '')), true)
  }
}

// Container blocks have no direct prose. Only indentation may occur
// between their ordered semantic children.
function children(node) {
  for (const item of node.contents()) {
    if (item.type === 'text') same(item.data.trim(), '')
  }
  return node.children().toArray()
}

function plain(node) {
  same(node.children().length, 0)
  return node.text()
}

function comparePicture($, node, expected, cover = false) {
  same(Boolean(expected), true)
  const picture = node.children('picture')
  same(picture.length, 1)
  const parts = children(picture).map((item) => item.name)
  same(parts.pop(), 'img')
  same(parts.every((part) => part === 'source'), true)
  const img = node.find('picture > img')
  same(img.length, 1)
  same(node.find('img').length, 1)
  same(img.attr('alt'), expected.alt)
  same(img.attr('width'), String(expected.width))
  same(img.attr('height'), String(expected.height))
  same(img.attr('srcset'), undefined)
  const prefix = '/plates/' + expected.id + '-'
  if (cover) {
    same(img.attr('src'), prefix + 'large.jpg')
    same(node.find('source[type="image/webp"]').length, 1)
  } else {
    same([prefix + 'small.jpg', prefix + 'large.jpg'].includes(img.attr('src')), true)
  }
  for (const source of node.find('source')) {
    for (const candidate of ($(source).attr('srcset') ?? '').split(',')) {
      const [file, descriptor] = candidate.trim().split(/\s+/)
      same(file.startsWith(prefix), true)
      const suffix = file.slice(prefix.length)
      if (!cover && ['small.webp', 'large.jpg'].includes(suffix)) continue
      same(/^\d+\.webp$/.test(suffix), true)
      same(descriptor, suffix.replace('.webp', 'w'))
    }
  }
  for (const link of node.find('a')) {
    same(plain($(link)), 'View larger picture')
    same($(link).attr('href'), prefix + 'large.jpg')
  }
}

export function compareCover($, baseline) {
  const cover = $('figure.frontispiece')
  same(cover.length, 1)
  same($('img').length, 1)
  visibleMarkup($, cover)
  same(children(cover).map((item) => item.name), ['picture', 'figcaption'])
  same(plain(cover.children('figcaption')), 'Frontispiece')
  comparePicture($, cover, baseline.images.find((item) => item.id === baseline.frontispiece), true)
}

// The source here is the independent T10/T11 reconstruction. Compare
// semantic nodes in order, without counting controls as manuscript words.
export function compareSection($, section, images) {
  const article = $('article')
  same(article.length, 1)
  same(article.attr('id'), section.id)
  visibleMarkup($, article)
  const elements = children(article)
  same(elements.length, section.blocks.length)
  const title = section.blocks.findIndex((block) => block.type === 'heading')
  for (const [i, block] of section.blocks.entries()) {
    const node = $(elements[i])
    same(node.attr('id'), block.id)
    const tag = elements[i].name
    switch (block.type) {
      case 'heading':
        same(tag, i === title ? 'h1' : 'h2')
        same(plain(node), block.text)
        break
      case 'paragraph': {
        same(tag, 'p')
        const runs = node.contents().toArray().filter((item) => item.type !== 'comment').map((item) => {
          if (item.type === 'text') return item.data
          same(item.name, 'em')
          return { em: plain($(item)) }
        })
        same(runs, block.runs)
        break
      }
      case 'verse':
        same(tag, 'pre')
        same(plain(node), block.lines.join('\n'))
        break
      case 'quote':
        same(tag, 'blockquote')
        same(children(node).map((item) => [item.name, plain($(item))]),
          [['p', block.text], ['cite', block.cite]])
        break
      case 'list':
        same(tag, 'ol')
        same(node.attr('start') ?? '1', String(block.start))
        same(node.is('[reversed], [type]'), false)
        same(node.find('li[value], li[type]').length, 0)
        same(children(node).map((item) => [item.name, plain($(item))]), block.items.map((text) => ['li', text]))
        break
      case 'figure': {
        same(tag, 'figure')
        const expected = ['picture']
        if (node.children('a').length) expected.push('a')
        if (block.caption || block.credit) expected.push('figcaption')
        same(children(node).map((item) => item.name), expected)
        comparePicture($, node, images.find((item) => item.id === block.image))
        const caption = node.children('figcaption').contents().toArray()
          .filter((item) => item.type !== 'comment' && (item.type !== 'text' || item.data.trim()))
        if (block.caption) {
          const text = caption.shift()
          same(text?.type, 'text')
          same(text.data.trim(), block.caption.trim())
        }
        if (block.credit) {
          const credit = $(caption.shift())
          same(credit.is('span.credit'), true)
          same(plain(credit), block.credit)
        }
        same(caption.length, 0)
        break
      }
      default:
        throw new Error('Unknown edition block')
    }
  }
}

const page = /^(?:404\.html|(?:(?:introduction|contents|chapter\/(?:[1-9]|1[0-8])|references|illustrations)\/)?index\.html)$/
const asset = /^(?:_redirects|reader\.js|_astro\/[\w.-]+\.css|fonts\/[\w-]+\.(?:woff2|txt)|plates\/[a-z0-9-]+\.(?:jpg|webp))$/

// The filesystem and Git checks use the same [relative path, SHA-256] pairs.
export function inventoryDigest(files) {
  return createHash('sha256').update(JSON.stringify(files.sort())).digest('hex')
}

// Bind names and bytes, independently of mtimes and platform enumeration.
// Compare with a fresh reconstruction to catch substitutions of valid files.
export function siteDigest(root) {
  const files = []
  const refuse = () => { throw new Error('Unexpected edition output') }
  function visit(path) {
    if (!lstatSync(join(root, path)).isDirectory()) refuse()
    for (const entry of readdirSync(join(root, path), { withFileTypes: true })) {
      const name = path + entry.name
      if (entry.isDirectory()) {
        visit(name + '/')
        continue
      }
      if (!entry.isFile() || (!page.test(name) && !asset.test(name))) refuse()
      const file = join(root, name)
      if (lstatSync(file).nlink !== 1) refuse()
      const bytes = readFileSync(file)
      if (bytes.includes('%PDF-')) refuse()
      if (name === 'reader.js' && !bytes.equals(readFileSync(new URL('../public/reader.js', import.meta.url)))) refuse()
      if (page.test(name) || /\.(txt|css|js)$/.test(name)) {
        const text = bytes.toString().replace('<script src="/reader.js" defer></script>', '')
        if (/Sample edition|Invented text and pictures|<script\b|-----BEGIN [A-Z ]*PRIVATE KEY|\b(?:password|api[_-]?key|access[_-]?token)\s*[:=]/i.test(text)) refuse()
      }
      files.push([name, createHash('sha256').update(bytes).digest('hex')])
    }
  }
  visit('')
  return inventoryDigest(files)
}
