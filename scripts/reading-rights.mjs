import { closeSync, lstatSync, openSync, readdirSync, readFileSync, readSync } from 'node:fs'
import { join } from 'node:path'
import { unescape as decodeURL } from 'node:querystring'
import { load } from 'cheerio'

// Keep the expected wording independent of the renderer.
const notice = 'Free to read here for personal use. The respective rights holders reserve all other rights, ' +
  'including commercial use and redistribution, except where permitted by law.'

function checkFooter($) {
  const footer = $('main ~ footer')
  if (footer.length !== 1 || footer.text().trim().replace(/\s+/g, ' ') !== notice) {
    throw new Error('Missing or changed personal reading notice')
  }
}

// A draft can be checked for wording while its private list is pending.
export function checkNotice($) {
  $('script, style, template, [hidden], [aria-hidden="true"]').remove()
  checkFooter($)
}

function compact(value) {
  return value.normalize('NFKC').toLowerCase().replace(/[\s\0\p{Default_Ignorable_Code_Point}]/gu, '')
}

// The real list stays with the maintainer. Do not echo suspect words, file
// names or I/O diagnostics into release reports.
export function checkReadingRights(root, privateDetails) {
  if (!Array.isArray(privateDetails) || !privateDetails.length ||
      privateDetails.some((term) => typeof term !== 'string' || !compact(term))) {
    throw new Error('Missing private detail checks')
  }
  const terms = privateDetails.map(compact)
  const pending = new Set(['index.html', 'introduction/index.html', 'references/index.html', 'illustrations/index.html',
    ...Array.from({ length: 18 }, (_, i) => `chapter/${i + 1}/index.html`)])
  const disclosure = new Error('Private detail in reader output')
  const incomplete = new Error('Missing or changed personal reading notice')

  function inspect(value) {
    const text = compact(value)
    if (terms.some((term) => text.includes(term))) throw disclosure
    return text
  }

  function inspectAttribute(value) {
    inspect(value)
    if (/[+%]/.test(value)) inspect(decodeURL(value.replaceAll('+', ' ')))
  }

  // Decode across chunk boundaries and keep a matching suffix even if a
  // phrase spans buffers separated by whitespace or invisible characters.
  const buffer = Buffer.alloc(64 * 1024)
  const overlap = Math.max(...terms.map((term) => term.length))
  function scanAsset(file) {
    const decoder = new TextDecoder()
    const fd = openSync(file, 'r')
    try {
      let suffix = ''
      for (;;) {
        const count = readSync(fd, buffer)
        const text = decoder.decode(buffer.subarray(0, count), { stream: count > 0 })
        suffix = inspect(suffix + text).slice(-overlap)
        if (!count) break
      }
    } finally {
      closeSync(fd)
    }
  }

  function scan(directory) {
    for (const entry of readdirSync(join(root, directory), { withFileTypes: true })) {
      const path = directory + entry.name
      inspectAttribute(path)
      if (entry.isDirectory()) {
        scan(path + '/')
        continue
      }
      if (!entry.isFile()) throw new Error()
      if (!/\.html?$/i.test(path)) {
        scanAsset(join(root, path))
        continue
      }
      const text = readFileSync(join(root, path), 'utf8')
      inspect(text)
      // Include split passages and decoded entities in e.g. alt and meta.
      const $ = load(text)
      inspect($.root().text())
      for (const element of $('*')) {
        for (const value of Object.values(element.attribs)) inspectAttribute(value)
      }
      // Hidden asides can interrupt a phrase in the source but leave it
      // visible as a single sequence to readers.
      $('script, style, template, [hidden]').remove()
      inspect($.root().text())
      $('[aria-hidden="true"]').remove()
      inspect($.root().text())
      if (pending.delete(path) && path === 'index.html') {
        try { checkFooter($) } catch { throw incomplete }
      }
    }
  }

  try {
    if (!lstatSync(root).isDirectory()) throw new Error()
    scan('')
  } catch (error) {
    if (error === disclosure || error === incomplete) throw error
    throw new Error('Could not inspect reader output')
  }
  if (pending.size) throw incomplete
}
