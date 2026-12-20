import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'astro/zod'
import { compareSections } from '../scripts/text-fidelity.mjs'
import { preparePhoto } from '../scripts/photos.mjs'
import source from './sample.json'

const id = z.string().regex(/^[a-z][a-z0-9-]*$/)
// Bare notation such as <bend> is prose. Reject active elements, closing tags
// and tags with attributes. All text still goes through Astro's escaping.
const markup = /<\s*(?:[!?/]|(?:script|style|iframe|object|embed|svg|math|link|meta|base|img)\b|[a-z][\w:-]*[\s/=])/i
const text = z.string().regex(/\S/).refine((s) => !markup.test(s), 'Unexpected markup')
const run = z.union([text, z.strictObject({ em: text })])
const block = z.discriminatedUnion('type', [
  z.strictObject({ id, type: z.literal('heading'), text }),
  z.strictObject({ id, type: z.literal('paragraph'), runs: z.array(run).min(1) }),
  z.strictObject({ id, type: z.literal('verse'), lines: z.array(text).min(1) }),
  z.strictObject({ id, type: z.literal('quote'), text, cite: text }),
  z.strictObject({ id, type: z.literal('figure'), image: id, caption: text.optional(), credit: text.optional() }),
  z.strictObject({ id, type: z.literal('list'), start: z.int().positive(), items: z.array(text).min(1) }),
])
const book = z.strictObject({
  frontispiece: z.literal('river'),
  images: z.array(z.strictObject({ id, src: text, alt: text })).min(1),
  sections: z.array(z.strictObject({ id, title: text, blocks: z.array(block).min(1) })).length(21),
})

// This sample has a fixed shape. The renderer never takes routes or HTML from data.
export function validateBook(input: unknown, baseline?: unknown, imageBaseline?: unknown) {
  const data = book.parse(input)
  const images = new Set<string>()
  for (const image of data.images) {
    if (images.has(image.id) || image.src !== `/sample/${image.id}.svg`) {
      throw new Error(`Duplicate image or invalid asset path for ${image.id}`)
    }
    const path = resolve('public', image.src.slice(1))
    if (!lstatSync(path, { throwIfNoEntry: false })?.isFile() || realpathSync(path) !== path) {
      throw new Error(`Missing or linked image: ${image.id}`)
    }
    images.add(image.id)
  }
  if (!images.has(data.frontispiece)) throw new Error('Missing frontispiece')

  const ids = new Set(data.sections.map((section) => section.id))
  for (const [i, section] of data.sections.entries()) {
    const title = i === 0 ? 'Introduction' : i <= 18 ? `Chapter ${i}` : i === 19 ? 'References' : 'Illustrations'
    if (section.id !== title.toLowerCase().replace(' ', '-') || section.title !== title) {
      throw new Error(`Expected section ${title} at position ${i + 1}`)
    }
    let nextItem = 1
    for (const item of section.blocks) {
      if (ids.has(item.id)) throw new Error(`Duplicate block ID: ${item.id}`)
      ids.add(item.id)
      if (item.type === 'figure' && !images.has(item.image)) {
        throw new Error(`Unknown image for figure ${item.id}`)
      }
      if (item.type === 'list') {
        if (item.start !== nextItem) throw new Error(`Incorrect list number in ${item.id}`)
        nextItem += item.items.length
      }
    }
  }
  if (baseline !== undefined) compareSections(data.sections, baseline)
  if (imageBaseline !== undefined && !isDeepStrictEqual(data.images, imageBaseline)) {
    throw new Error('Image identity or alternative changed')
  }
  return data
}

export const sample = validateBook(source)
const prepared = await Promise.all(sample.images.map((image) =>
  preparePhoto(image, readFileSync('public' + image.src))))
export const sampleFiles = new Map(prepared.flatMap(({ files }) => [...files]))
export const images = new Map(prepared.map(({ photo }) => [photo.id, photo]))
export const frontispiece = images.get(sample.frontispiece)!
export const sections = sample.sections.map((section) => ({
  ...section,
  href: `/${section.id.replace('chapter-', 'chapter/')}/`,
}))
