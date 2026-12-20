import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { isDeepStrictEqual as equal } from 'node:util'
import { requireTextReview, verifyTextDraft } from './text-fidelity.mjs'

const project = realpathSync(resolve(import.meta.dirname, '..'))
const hash = (data) => createHash('sha256').update(data).digest('hex')
const identity = (data) => hash(JSON.stringify(data))
const front = ['avatar', 'cover', 'history', 'humble', 'insta', 'ladder', 'upstream']

function check(ok) {
  if (!ok) throw new Error('Unverified picture placement or image evidence')
}

// Use painted occurrences, not the PDF object table or the illustration list.
// Slots are the number of physical body lines preceding a picture.
function locate(record, photos) {
  const lines = []
  const slots = new Map()
  let index = 0
  for (const page of record.pages) {
    const body = page.lines.filter((line) => !line.footer)
    const items = [...body, ...page.images].sort((a, b) => a.box[1] - b.box[1] || a.box[0] - b.box[0])
    for (const item of items) {
      if (item.id) {
        lines.push(item)
        continue
      }
      const photo = photos[index++]
      check(photo && photo.page === page.number && equal(photo.box, item.box))
      if (!slots.has(lines.length)) slots.set(lines.length, [])
      slots.get(lines.length).push(photo)
    }
  }
  check(index === photos.length && new Set(photos.map((photo) => photo.id)).size === photos.length)
  return { lines, slots }
}

function fragment(runs, start, end) {
  const result = []
  let offset = 0
  for (const run of runs) {
    const value = run.em ?? run
    const text = value.slice(Math.max(0, start - offset), Math.max(0, end - offset))
    if (text) result.push(run.em ? { em: text } : text)
    offset += value.length
  }
  check(result.length)
  return result
}

export function illustrate(record, photos, placements = []) {
  const { lines, slots } = locate(record, photos)
  const blocks = []
  function insert(slot, passage) {
    for (const photo of slots.get(slot) ?? []) {
      const { id, image, caption, credit } = photo
      const figure = { id, type: 'figure', image }
      if (caption) figure.caption = caption
      if (credit) figure.credit = credit
      if (passage) figure.passage = passage
      blocks.push(figure)
      placements.push({ ...photo, after: lines[slot - 1]?.id ?? null, before: lines[slot]?.id ?? null,
        passage: passage ?? null })
    }
  }
  let first = 0
  for (const [i, block] of record.section.blocks.entries()) {
    const map = record.mapping[i]
    const body = lines.slice(first, first + map.lines.length)
    check(map.id === block.id && equal(body.map((line) => line.id), map.lines))
    insert(first)
    if (!body.some((_, j) => j && slots.has(first + j))) {
      blocks.push(block)
    } else {
      check(block.type === 'paragraph')
      const prose = block.runs.map((run) => run.em ?? run).join('')
      let offset = 0
      let start = 0
      let part = 1
      for (const [j, line] of body.entries()) {
        check(prose.startsWith(line.text, offset))
        offset += line.text.length
        const end = j + 1 === body.length
        if (end || slots.has(first + j + 1)) {
          const piece = { ...block, runs: fragment(block.runs, start, offset) }
          if (part > 1) {
            piece.id += '-part-' + part
            piece.continuedFrom = block.id
          }
          blocks.push(piece)
          if (!end) insert(first + j + 1, block.id)
          part++
          start = offset + (prose[offset] === ' ' ? 1 : 0)
        }
        if (!end && prose[offset] === ' ') offset++
      }
      check(offset === prose.length)
    }
    first += body.length
  }
  check(first === lines.length)
  insert(first)
  return { ...record.section, blocks }
}

function imageData(source, alt) {
  check(typeof alt === 'string' && alt.trim() && !/[<>\x00-\x1f]/.test(alt))
  const { id, width, height } = source
  return { id, width, height, alt }
}

function frontMatter(section) {
  const figure = (name) => ({ id: 'intro-' + name, type: 'figure', image: 'home-' + name })
  const blocks = [...section.blocks]
  blocks.splice(2, 0, figure('avatar'))
  // Retain the homepage gallery order. The final two images are already
  // represented by the full photograph in the chapter and the frontispiece.
  blocks.push(...['humble', 'history', 'insta', 'cover'].map(figure))
  return { ...section, blocks }
}

export function assemble(text, masters, observations) {
  check(equal(masters.front.map((item) => item.name), front) &&
    equal(Object.keys(observations.front).sort(), front) &&
    equal(observations.overlap, { ladder: [9, 18, 1] }) &&
    Object.keys(observations.chapters).length === 18)
  const images = []
  const sections = [frontMatter(text[0].section)]
  const reviews = []
  const placements = []
  const coverage = []
  const lists = text[20].section.blocks.filter((block) => block.type === 'list')
  check(lists.length === 18)
  function review(kind, key, data) {
    reviews.push({ kind, key, id: identity({ kind, key, data }) })
  }

  for (const source of masters.front) {
    const { name } = source
    check(source.id === 'home-' + name && source.orientation === (name === 'ladder' ? 8 : 1))
    const image = imageData(source, observations.front[name])
    const overlap = observations.overlap[name]
    if (!overlap) images.push(image)
    review('homepage', source.id, { source, image, overlap })
  }
  let cursor = 0
  for (let chapter = 1; chapter <= 18; chapter++) {
    const record = text[chapter]
    const alternatives = observations.chapters[chapter]
    const photos = []
    for (const page of record.pages) {
      for (const [i, item] of page.images.entries()) {
        const source = masters.photos[cursor++]
        const { id, box, index, name, width, height } = source
        check(source.chapter === chapter && source.page === page.number && index === i + 1 &&
          id === ['chapter', chapter, 'p' + page.number, 'i' + index].join('-') &&
          item.name === name && equal(item.box, box))
        const ratio = (box[2] - box[0]) / (box[3] - box[1])
        check(Math.abs(ratio * height / width - 1) < .003)
        images.push(imageData(source, alternatives[photos.length]))
        photos.push({ id: 'figure-' + id, image: id, page: page.number, box })
      }
    }
    check(Array.isArray(alternatives) && alternatives.length === photos.length)
    const list = lists[chapter - 1]
    const counts = { chapter, photos: photos.length, start: list.start, entries: list.items.length }
    coverage.push(counts)
    if (counts.photos !== counts.entries) review('list-difference', chapter, { counts, list })
    sections.push(illustrate(record, photos, placements))
  }
  sections.push(text[19].section, text[20].section)
  check(cursor === 305 && masters.photos.length === cursor &&
    masters.photos.filter((item) => item.mask).length === 295)
  check(equal(coverage.filter((row) => row.photos !== row.entries)
    .map((row) => [row.chapter, row.photos, row.start, row.entries]),
  [[8, 17, 113, 18], [11, 13, 158, 12], [12, 41, 170, 39], [13, 25, 209, 21]]))
  check(placements.length === cursor)
  for (const [i, position] of placements.entries()) {
    const source = masters.photos[i]
    const image = images.find((item) => item.id === position.image)
    check(source.id === position.image && image)
    review('placement', source.id, { source, image, position })
  }
  const pair = placements.filter((position) => position.image.startsWith('chapter-12-p34-'))
  check(pair.length === 2 && pair[0].before?.startsWith('p34-') && pair[1].after?.startsWith('p34-'))
  check(placements.some((position) => position.image === 'chapter-9-p18-i1'))
  const book = { frontispiece: 'home-upstream', images, sections }
  const pictures = { masters, observations, coverage, placements, reviews, bookDigest: identity(book) }
  return { book, pictures }
}

function privatePath(path) {
  const actual = realpathSync(path)
  const rel = relative(project, actual)
  check((isAbsolute(rel) || rel.startsWith('..' + sep)) &&
    actual === resolve(path) && !lstatSync(path).isSymbolicLink())
  return actual
}

function read(path) {
  check(lstatSync(privatePath(path)).isFile())
  return JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
}

function checkMasters(root, masters) {
  const dir = privatePath(join(root, 'image-masters'))
  const files = new Set(readdirSync(dir))
  for (const source of [...masters.front, ...masters.photos]) {
    const name = source.id + '.png'
    check(/^[a-z][a-z0-9-]*\.png$/.test(name) && files.delete(name))
    const file = privatePath(join(dir, name))
    check(lstatSync(file).isFile())
    const bytes = readFileSync(file)
    check(hash(bytes) === source.sha256 && bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' &&
      bytes.readUInt32BE(16) === source.width && bytes.readUInt32BE(20) === source.height)
    if (source.chapter) check(bytes[25] === (source.mask ? 6 : 2))
    // These pixel-only masters contain no EXIF, XMP or ancillary chunks.
    let offset = 8
    while (offset < bytes.length) {
      const kind = bytes.toString('ascii', offset + 4, offset + 8)
      check(['IHDR', 'IDAT', 'IEND'].includes(kind))
      offset += bytes.readUInt32BE(offset) + 12
      check(offset <= bytes.length && (kind === 'IEND') === (offset === bytes.length))
    }
  }
  check(!files.size)
}

function write(path, data) {
  writeFileSync(path, JSON.stringify(data) + '\n', { flag: 'wx', mode: 0o600 })
}

function compose(root, inventory, observations, textDir) {
  for (let path = root; path !== dirname(path); path = dirname(path)) check(!existsSync(join(path, '.git')))
  const dest = privatePath(join(root, 'converted'))
  check(equal(readdirSync(dest), ['images.json']) && !existsSync(join(root, 'reconciliation.json')))
  const evidence = read(join(textDir, 'reconciliation.json'))
  const sections = read(join(textDir, 'converted', 'sections.json'))
  check(!evidence.pictures)
  verifyTextDraft(sections, evidence, inventory)
  const masters = read(join(dest, 'images.json'))
  const { book, pictures } = assemble(evidence.text, masters, observations)
  checkMasters(root, masters)
  write(join(dest, 'sections.json'), sections)
  write(join(dest, 'book.json'), book)
  write(join(root, 'reconciliation.json'), { ...evidence, pictures, pictureApprovals: [] })
}

// Reconstruct the reader from source lines and the independent private
// placement record. Never derive the baseline from the reader itself.
export function verifyPictures(directory, inventory, observations, reviewed = false) {
  const root = privatePath(directory)
  const evidence = read(join(root, 'reconciliation.json'))
  const sections = read(join(root, 'converted', 'sections.json'))
  const textReviews = verifyTextDraft(sections, evidence, inventory)
  const masters = read(join(root, 'converted', 'images.json'))
  const { book, pictures } = assemble(evidence.text, masters, observations)
  check(equal(pictures, evidence.pictures) && equal(book, read(join(root, 'converted', 'book.json'))))
  checkMasters(root, masters)
  if (reviewed) {
    requireTextReview(textReviews, evidence.approvals)
    requireTextReview(pictures.reviews, evidence.pictureApprovals)
    check(evidence.pictureApprovals.every((item) => item.bookDigest === pictures.bookDigest))
  }
  return book
}

if (import.meta.main) {
  try {
    const [mode, work, file, visual, text] = process.argv.slice(2)
    const root = privatePath(work)
    const inventory = read(file)
    const observations = read(visual)
    if (mode === 'compose' && process.argv.length === 7) {
      compose(root, inventory, observations, privatePath(text))
      console.log('Private illustrated draft created. Check the draft before use.')
    } else {
      check(['draft', 'reviewed'].includes(mode) && process.argv.length === 6)
      verifyPictures(root, inventory, observations, mode === 'reviewed')
      console.log(mode === 'draft' ? 'Illustrated draft checked. Reviews remain separate.' : 'Review records complete.')
    }
  } catch {
    console.error('Image evidence unverified. Hold the edition and inspect the private record.')
    process.exitCode = 1
  }
}
