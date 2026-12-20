import { z } from 'astro/zod'

const id = z.string().regex(/^[a-z][a-z0-9-]*$/)
// The sample includes bare notation like <bend>. Neither reader accepts
// active markup, attributes or closing tags. Astro escapes all text.
const markup = /<\s*(?:[!?/]|(?:script|style|iframe|object|embed|svg|math|link|meta|base|img)\b|[a-z][\w:-]*[\s/=])/i
const text = z.string().regex(/\S/).refine((s) => !markup.test(s), 'Unexpected markup')
const run = z.union([text, z.strictObject({ em: text })])
const block = z.discriminatedUnion('type', [
  z.strictObject({ id, type: z.literal('heading'), text }),
  z.strictObject({ id, type: z.literal('paragraph'), runs: z.array(run).min(1), continuedFrom: id.optional() }),
  z.strictObject({ id, type: z.literal('verse'), lines: z.array(text).min(1) }),
  z.strictObject({ id, type: z.literal('quote'), text, cite: text }),
  z.strictObject({ id, type: z.literal('figure'), image: id, caption: text.optional(),
    credit: text.optional(), passage: id.optional() }),
  z.strictObject({ id, type: z.literal('list'), start: z.int().positive(), items: z.array(text).min(1) }),
])
const sections = z.array(z.strictObject({ id, title: text, blocks: z.array(block).min(1) })).length(21)
export const sampleSchema = z.strictObject({
  frontispiece: z.literal('river'),
  images: z.array(z.strictObject({ id, src: text, alt: text })).min(1),
  sections,
})
const privateSchema = z.strictObject({
  frontispiece: z.literal('home-upstream'),
  images: z.array(z.strictObject({ id, width: z.int().positive(), height: z.int().positive(), alt: text })).min(1),
  sections,
})

export function checkOrder(data) {
  const images = new Set(data.images.map((image) => image.id))
  if (images.size !== data.images.length) throw new Error('Duplicate image')
  if (!images.has(data.frontispiece)) throw new Error('Missing frontispiece')
  const ids = new Set(data.sections.map((section) => section.id))
  for (const [i, section] of data.sections.entries()) {
    const title = i === 0 ? 'Introduction' : i <= 18 ? `Chapter ${i}` : i === 19 ? 'References' : 'Illustrations'
    if (section.id !== title.toLowerCase().replace(' ', '-') || section.title !== title) {
      throw new Error(`Expected section ${title} at position ${i + 1}`)
    }
    let nextItem = 1
    const paragraphs = new Set()
    for (const item of section.blocks) {
      if (ids.has(item.id)) throw new Error('Duplicate block ID')
      ids.add(item.id)
      if (item.type === 'figure' && !images.has(item.image)) throw new Error('Unknown image for figure')
      const passage = item.passage ?? item.continuedFrom
      if (passage && !paragraphs.has(passage)) throw new Error('Missing associated passage')
      if (item.type === 'paragraph') paragraphs.add(item.id)
      if (item.type === 'list') {
        if (item.start !== nextItem) throw new Error('Incorrect list number')
        nextItem += item.items.length
      }
    }
  }
}

export function validateEdition(input) {
  const data = privateSchema.parse(input)
  checkOrder(data)
  for (const section of data.sections) {
    if (section.blocks.find((item) => item.type !== 'figure')?.type !== 'heading') {
      throw new Error('Missing source heading')
    }
  }
  // The reviewed source still records the original homepage gallery. Apply
  // the web edition's selection after verifying it, before generating plates.
  const [intro] = data.sections
  intro.blocks = intro.blocks.filter((block) => block.type !== 'figure' || block.image === 'home-avatar')
  if (intro.blocks.filter((block) => block.type === 'figure').length !== 1) {
    throw new Error('Expected one introduction portrait')
  }
  data.images = data.images.filter(({ id }) => !id.startsWith('home-') ||
    id === 'home-avatar' || id === 'home-cover')
  const edition = { ...data, frontispiece: 'home-cover' }
  checkOrder(edition)
  return edition
}
