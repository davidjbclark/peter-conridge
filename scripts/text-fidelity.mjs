import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

// Compare structured runs, breaks, block identities and order. Never log the
// changed words. A renderer must supply an independent baseline, not its input.
export function compareSections(sections, baseline) {
  if (!Array.isArray(baseline) || baseline.length !== sections.length || !sections.length) {
    throw new Error('Incomplete section baseline')
  }
  for (const [i, section] of sections.entries()) {
    if (!isDeepStrictEqual(section, baseline[i])) {
      throw new Error(`Text or reading order changed in ${section.id}`)
    }
  }
}

export function requireTextReview(reviews, approvals) {
  const fail = () => { throw new Error('Incomplete or stale text review') }
  if (!Array.isArray(reviews) || !reviews.length || !Array.isArray(approvals)) fail()
  const remaining = new Set()
  for (const review of reviews) {
    if (!/^[a-f0-9]{64}$/.test(review?.id) || remaining.has(review.id)) fail()
    remaining.add(review.id)
  }
  for (const approval of approvals) {
    if (typeof approval?.reviewer !== 'string' || !approval.reviewer.trim() ||
        !remaining.delete(approval.id)) fail()
  }
  if (remaining.size) fail()
}

function check(ok) {
  if (!ok) throw new Error('Incomplete source mapping or stale text review')
}

// Replay the source-bound decision IDs independently of the Python grouping
// heuristics. Every proposed join and exclusion must have its own decision.
function decisions(record) {
  const { section, mapping, pages, revision, reviews } = record
  const data = JSON.stringify({ section, mapping, pages, revision })
  const digest = createHash('sha256').update(data).digest()
  const pending = new Set()
  for (const { id, ...item } of reviews) {
    const key = JSON.stringify(item)
    check(!pending.has(key) && id === createHash('sha256').update(digest).update(key).digest('hex'))
    pending.add(key)
  }
  const decision = (kind, where) => check(pending.delete(JSON.stringify({ kind, ...where })))
  decision.finish = () => check(pending.size === 0)
  return decision
}

function compareLines(block, lines, decision) {
  if (block.type === 'verse') {
    decision('verse', { lines: lines.map((line) => line.id) })
    return check(isDeepStrictEqual(block.lines, lines.map((line) => line.text)))
  }
  const items = []
  for (const [i, line] of lines.entries()) {
    const numbered = block.type === 'list' && /^(\d+)\.\s*/.exec(line.text)
    if (numbered) {
      check(Number(numbered[1]) === block.start + items.length)
      items.push(line.text.slice(numbered[0].length))
    } else if (i === 0) {
      check(block.type !== 'list')
      items.push(line.text)
    } else {
      const prev = lines[i - 1]
      const hyphen = /[-‐\u00ad]$/.test(prev.text)
      if (block.type !== 'list' && prev.id.split('-')[0] === line.id.split('-')[0] &&
          line.box[1] - prev.box[3] > 40) {
        decision('interruption', { lines: [prev.id, line.id] })
      }
      decision(hyphen ? 'hyphen' : 'join', { lines: [prev.id, line.id] })
      items[items.length - 1] += (hyphen ? '' : ' ') + line.text
    }
  }
  if (block.type === 'list') return check(isDeepStrictEqual(items, block.items))
  if (block.type === 'quote') {
    decision('quotation', { lines: lines.map((line) => line.id) })
    return check(items[0] === block.text + ' ' + block.cite)
  }
  if (block.type === 'heading') return check(items[0] === block.text)
  check(block.type === 'paragraph' && items[0] === block.runs.map((r) => r.em ?? r).join(''))
}

export function verifyTextDraft(sections, evidence, inventory) {
  const { text, revision } = evidence
  check(revision === '93a0303' && text.length === 21 && inventory.length === 20)
  compareSections(sections, text.map((record) => record.section))
  let pages = 0
  for (const [i, record] of text.entries()) {
    const { section, mapping } = record
    const id = i === 0 ? 'introduction' : i <= 18 ? 'chapter-' + i : i === 19 ? 'references' : 'illustrations'
    check(section.id === id && section.blocks.length === mapping.length && mapping.length)
    const decision = decisions(record)
    const body = []
    if (i === 0) {
      check(record.revision === revision && mapping.length === 8)
    } else {
      check(isDeepStrictEqual(record.source, inventory[i - 1]) && record.pages.length === record.source.pages)
      let previous
      for (const [p, page] of record.pages.entries()) {
        pages++
        check(page.number === p + 1 && /^[a-f0-9]{64}$/.test(page.render.sha256))
        for (const kind of ['page', ...page.flags]) decision(kind, { page: p + 1 })
        for (const [n, line] of page.lines.entries()) {
          check(line.id === 'p' + (p + 1) + '-l' + (n + 1) &&
            line.runs.map((run) => run.text).join('') === line.text)
          if (line.footer) {
            check(/^\d+$/.test(line.text) && n === page.lines.length - 1 &&
              line.box[1] > page.height * .9 && line.box[0] > page.width * .7)
            decision('running-number', { lines: [line.id] })
          } else {
            if (i <= 18 && previous && previous.page !== p) {
              decision('page-break', { lines: [previous.id, line.id] })
            }
            previous = { page: p, id: line.id }
            body.push(line)
          }
        }
      }
    }
    let offset = 0
    let entries = 0
    for (const [b, block] of section.blocks.entries()) {
      const entry = mapping[b]
      check(entry.id === block.id && entry.lines.length)
      if (i === 0) {
        decision('introduction', { line: entry.lines[0] })
        continue
      }
      const lines = body.slice(offset, offset + entry.lines.length)
      check(isDeepStrictEqual(lines.map((line) => line.id), entry.lines))
      compareLines(block, lines, decision)
      offset += lines.length
      if (block.type === 'list') {
        check(block.start === entries + 1)
        entries += block.items.length
      }
    }
    check(offset === body.length && entries === (i === 19 ? 138 : i === 20 ? 299 : 0))
    decision.finish()
  }
  check(pages === 500)
  return text.flatMap((item) => item.reviews)
}

if (import.meta.main) {
  try {
    const [mode, root, file] = process.argv.slice(2)
    check(['draft', 'reviewed'].includes(mode) && process.argv.length === 5)
    const json = (path) => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
    const evidence = json(join(root, 'reconciliation.json'))
    const reviews = verifyTextDraft(json(join(root, 'converted', 'sections.json')), evidence, json(file))
    if (mode === 'reviewed') requireTextReview(reviews, evidence.approvals)
    console.log(mode === 'draft' ? 'Draft mapping checked. Review remains separate.' : 'Text review records complete.')
  } catch {
    console.error('Text fidelity unverified. Hold the edition and inspect the private evidence.')
    process.exitCode = 1
  }
}
