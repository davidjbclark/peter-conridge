import sharp from 'sharp'

// With scripting off, native lazy loading can fetch every photo at once.
// Leave room for the text, fonts and headers alongside 41 small pictures.
const detailLimit = 14_000

// Inputs are the trusted sample SVGs or pre-oriented PNG masters. Return
// one picture at a time so an isolated book build can stream files to disk.
export async function preparePhoto(image, bytes) {
  const { id, alt } = image
  if (!/^[a-z][a-z0-9-]*$/.test(id)) throw new Error('Invalid picture identifier')
  const source = sharp(bytes)
  const { width, height, format } = await source.metadata()
  const sample = format === 'svg' && image.src === `/sample/${id}.svg`
  if (!sample && (format !== 'png' || width !== image.width || height !== image.height)) {
    throw new Error('Unexpected picture source or dimensions')
  }
  const files = new Map()
  function add(suffix, data) {
    const name = `${id}-${suffix}`
    files.set(name, data)
    return '/plates/' + name
  }
  const largest = Math.min(width, 960)
  const sizes = [360, 540, 720].filter((size) => size < largest).concat(largest)
  const candidates = []
  const resize = (width) => source.clone().resize({ width, withoutEnlargement: true })
  // JPEG has no alpha channel. Composite on the page colour to avoid black edges.
  const jpeg = (size, quality) => resize(size).flatten({ background: '#fbf5e8' }).jpeg({ quality }).toBuffer()
  for (const size of sizes) {
    const data = await resize(size).webp({ quality: 80 }).toBuffer()
    candidates.push(add(size + '.webp', data) + ' ' + size + 'w')
  }
  const src = sample ? image.src : add('large.jpg', await jpeg(largest, 81))
  // Keep the widest useful thumbnail, including transparent edges. Reduce
  // the dimensions for unusually tall or highly detailed subjects.
  let smallWidth = Math.min(width, 360)
  for (;;) {
    const webp = await resize(smallWidth).webp({ quality: 64 }).toBuffer()
    const fallback = sample ? undefined : await jpeg(smallWidth, 62)
    const size = Math.max(webp.length, fallback?.length ?? 0)
    if (size <= detailLimit) {
      const photo = {
        id, alt, width, height, src, srcset: candidates.join(', '),
        smallWidth, small: add('small.webp', webp),
        smallFallback: fallback && add('small.jpg', fallback),
      }
      return { photo, files }
    }
    smallWidth = Math.floor(smallWidth * Math.sqrt(detailLimit / size) * 0.95)
    if (!smallWidth) throw new Error('Unable to fit picture in the download budget')
  }
}
