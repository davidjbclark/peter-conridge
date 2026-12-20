import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { checkOrder, sampleSchema } from '../scripts/book-schema.mjs'
import { compareSections } from '../scripts/text-fidelity.mjs'
import { preparePhoto } from '../scripts/photos.mjs'
import source from './sample.json'

// This sample has a fixed shape. The renderer never takes routes or HTML from data.
export function validateBook(input: unknown, baseline?: unknown, imageBaseline?: unknown) {
  const data = sampleSchema.parse(input)
  checkOrder(data)
  for (const image of data.images) {
    if (image.src !== `/sample/${image.id}.svg`) {
      throw new Error(`Duplicate image or invalid asset path for ${image.id}`)
    }
    const path = resolve('public', image.src.slice(1))
    if (!lstatSync(path, { throwIfNoEntry: false })?.isFile() || realpathSync(path) !== path) {
      throw new Error(`Missing or linked image: ${image.id}`)
    }
  }
  if (baseline !== undefined) compareSections(data.sections, baseline)
  if (imageBaseline !== undefined && !isDeepStrictEqual(data.images, imageBaseline)) {
    throw new Error('Image identity or alternative changed')
  }
  return data
}

export const edition = { label: 'Sample edition', sample: true }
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
