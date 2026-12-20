import { gzipSync } from 'node:zlib'

const totalLimit = 1_000_000
const scriptLimit = 50_000

// The reader emits local, comma-separated picture candidates with width
// descriptors. Link hints never grant permission to fetch a new picture.
function candidates(value) {
  return value.split(',').map((item) => item.trim().split(/\s+/)[0])
}

export function pagePictures($, base) {
  const pictures = new Set()
  for (const node of $('img, picture source')) {
    const src = $(node).attr('src')
    const srcset = $(node).attr('srcset')
    const urls = srcset ? candidates(srcset) : []
    if (src) urls.push(src)
    for (const url of urls) {
      const target = new URL(url, base)
      if (target.origin !== base.origin || !/\.(svg|webp|jpe?g|png|avif)$/i.test(target.pathname)) {
        throw new Error('Invalid picture destination')
      }
      pictures.add(target.pathname)
    }
  }
  return pictures
}

const script = /\.m?js$/i
const styleOrFont = /\.(css|woff2?)$/i

function related(path, pictures) {
  return pictures.has(path) || script.test(path) || styleOrFont.test(path)
}

export function checkHints($, base, pictures) {
  for (const node of $('link[rel]')) {
    const rel = $(node).attr('rel').toLowerCase().split(/\s+/)
    if (!rel.some((hint) => ['preload', 'prefetch', 'modulepreload', 'prerender'].includes(hint))) continue
    const href = $(node).attr('href')
    const srcset = $(node).attr('imagesrcset')
    const urls = srcset ? candidates(srcset) : []
    if (href) urls.push(href)
    for (const url of urls) {
      const target = new URL(url, base)
      if (target.origin !== base.origin || !related(target.pathname, pictures)) {
        throw new Error('Unrelated preload or prefetch')
      }
    }
  }
  if ($('script[type="speculationrules" i]').length) throw new Error('Speculative prefetch rules')
}

// Account for the encoded response bodies reported by the browser, keeping
// repeated transfers distinct even when the URL is the same.
export function checkTransfers($, pictures, { path, requests }) {
  if (!Array.isArray(requests) || requests[0]?.type !== 'document' || requests[0].path !== path) {
    throw new Error('Missing first document transfer')
  }
  let totalBytes = 0
  let scriptBytes = 0
  for (const [i, request] of requests.entries()) {
    const { path: url, type, bodyBytes, headerBytes } = request
    if (typeof url !== 'string' || !url.startsWith('/') || url.startsWith('//') ||
        typeof type !== 'string' || !type.trim() ||
        !Number.isSafeInteger(bodyBytes) || bodyBytes <= 0 ||
        !Number.isSafeInteger(headerBytes) || headerBytes <= 0) {
      throw new Error('Invalid transfer measurement')
    }
    // Classify by destination too. A fetch or XHR can request another page
    // or its photos without reporting a document or image resource type.
    if (i && (type === 'document' || !related(url, pictures))) {
      throw new Error('Unrelated download')
    }
    totalBytes += bodyBytes + headerBytes
    if (type === 'script' || script.test(url)) scriptBytes += bodyBytes
  }
  // Inline scripts are already in the document transfer. Add only their
  // compressed size to the script allowance.
  for (const node of $('script:not([src])')) {
    const source = $(node).text()
    if (source) scriptBytes += gzipSync(source).length
  }
  if (totalBytes > totalLimit) throw new Error(`Transferred ${totalBytes} bytes, limit ${totalLimit}`)
  if (scriptBytes > scriptLimit) throw new Error(`Script bodies ${scriptBytes} bytes, limit ${scriptLimit}`)
  return { totalBytes, scriptBytes }
}
