import { execFileSync } from 'node:child_process'
import { expect, test } from 'vitest'

async function reader() {
  const path = '../src/book.ts'
  return import(/* @vite-ignore */ path)
}

test('detects reordered paragraphs and changes to verse, emphasis, quotations and credits', async () => {
  const { sample, validateBook } = await reader()
  const baseline = structuredClone(sample.sections)
  expect(() => validateBook(sample, baseline)).not.toThrow()
  const changed = structuredClone(sample)
  const intro = changed.sections[0].blocks
  intro.splice(1, 2, intro[2], intro[1])
  expect(() => validateBook(changed, baseline)).toThrow(/introduction/)

  for (const id of ['refrain', 'marks', 'crossing']) {
    const copy = structuredClone(sample)
    const block = copy.sections[1].blocks.find((item: { id: string }) => item.id === id)
    if (id === 'marks') block.runs[1] = block.runs[1].em
    if (id === 'refrain') block.lines.pop()
    if (id === 'crossing') block.cite = 'Another notebook'
    expect(() => validateBook(copy, baseline)).toThrow(/chapter-1/)
  }
  for (const i of [19, 20]) {
    const copy = structuredClone(sample)
    const list = copy.sections[i].blocks.find((item: { type: string }) => item.type === 'list')
    list.items[0] += ' (credit changed)'
    expect(() => validateBook(copy, baseline)).toThrow(new RegExp(copy.sections[i].id))
  }
})

// Keep the generated PDF and raster proof in a disposable directory.
const fixture = String.raw`
import json, sys
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from pypdf import PageObject
from reportlab.pdfgen.canvas import Canvas
sys.path.insert(0, "scripts")
from convert_text import convert_pdf

with TemporaryDirectory() as tmp:
    root = Path(tmp)
    source = root / "sample.pdf"
    canvas = Canvas(str(source), pagesize=(600, 800))
    canvas.setFont("Times-Roman", 12)
    canvas.drawString(72, 690, "First paragraph.")
    canvas.setFont("Times-Italic", 12)
    canvas.drawString(72, 640, "The boat")
    canvas.setFont("Times-Roman", 11)
    canvas.drawString(516, 40, "42")
    canvas.showPage()
    canvas.setFont("Times-Roman", 12)
    canvas.drawString(72, 720, "was bobbing by the half-")
    canvas.drawString(72, 704, "submerged quay.")
    canvas.showPage()
    canvas.showPage()
    canvas.drawString(72, 720, "Fin.")
    canvas.showPage()
    canvas.save()
    extract = PageObject.extract_text
    def second(page, *args, **kwargs):
        return extract(page, *args, **kwargs).replace("Fin.", "End.")
    with patch.object(PageObject, "extract_text", second):
        result = convert_pdf(source, "chapter-1", "Chapter 1", root / "proof")
    print(json.dumps(result))
`

test('maps both extractions to rendered pages and requires individual review of layout changes', async () => {
  const { sample, validateBook } = await reader()
  const missing = structuredClone(sample)
  missing.sections[1].blocks.splice(3, 1)
  expect(() => validateBook(missing, sample.sections)).toThrow(/chapter-1/)

  const { pages, section, mapping, reviews } = JSON.parse(execFileSync('python', [
    '-B', '-X', 'utf8', '-c', fixture,
  ], { encoding: 'utf8', timeout: 20000 }))
  expect(pages.map((page: { number: number }) => page.number)).toEqual([1, 2, 3, 4])
  expect(pages[0].lines[1].runs[0]).toMatchObject({ text: 'The boat', font: 'Times-Italic', size: 12 })
  expect(pages[0].lines[1].box[0]).toBeCloseTo(72)
  expect(pages[0].render.ink).toBeGreaterThan(0)
  expect(pages[2].render.ink).toBe(0)
  expect(pages[2].flags).toContain('blank')
  expect(pages[3].flags).toEqual(expect.arrayContaining(['low-text', 'conflict']))
  const split = section.blocks.find((block: { runs?: unknown[] }) =>
    block.runs?.some((run) => typeof run === 'object'))
  expect(split.runs).toEqual([{ em: 'The boat' }, ' was bobbing by the half-submerged quay.'])
  expect(mapping).toContainEqual({
    id: split.id, lines: [pages[0].lines[1].id, pages[1].lines[0].id, pages[1].lines[1].id],
  })
  expect(reviews.map((item: { kind: string }) => item.kind))
    .toEqual(expect.arrayContaining(['join', 'hyphen', 'running-number', 'conflict', 'blank']))
  const path = '../scripts/text-fidelity.mjs'
  const { requireTextReview } = await import(/* @vite-ignore */ path)
  const approvals = reviews.map(({ id }: { id: string }) => ({ id, reviewer: 'Synthetic reader' }))
  expect(() => requireTextReview(reviews, approvals)).not.toThrow()
  for (const approval of approvals) {
    expect(() => requireTextReview(reviews, approvals.filter((item: unknown) => item !== approval)))
      .toThrow(/review/i)
  }
  expect(() => requireTextReview(reviews, approvals.fill(approvals[0]))).toThrow(/review/i)
}, 25000)

test('retains short styled prose across interruptions and ordinary wraps beside verse', () => {
  const input = String.raw`
import json, sys
from pathlib import Path
from tempfile import TemporaryDirectory
from reportlab.pdfgen.canvas import Canvas
sys.path.insert(0, "scripts")
from convert_text import convert_pdf

with TemporaryDirectory() as tmp:
    root = Path(tmp)
    source = root / "short-lines.pdf"
    canvas = Canvas(str(source), pagesize=(600, 800))
    for top, bottom in [(700, 635), (570, 554)]:
        canvas.setFont("Times-Italic", 12)
        canvas.drawString(75, top, "A short note")
        canvas.setFont("Times-Roman", 12)
        canvas.drawString(75, bottom, "continues here.")
    canvas.drawString(105, 480, "Reeds in the wind,")
    canvas.drawString(105, 464, "a crease in the tide.")
    canvas.save()
    print(json.dumps(convert_pdf(source, "chapter-1", "Chapter 1", root / "proof")))
`
  const { section, reviews } = JSON.parse(execFileSync('python', [
    '-B', '-X', 'utf8', '-c', input,
  ], { encoding: 'utf8', timeout: 20000 }))
  const sentence = { type: 'paragraph', runs: [{ em: 'A short note' }, ' continues here.'] }
  expect(section.blocks).toMatchObject([
    sentence, sentence, { type: 'verse', lines: ['Reeds in the wind,', 'a crease in the tide.'] },
  ])
  for (const [kind, lines] of [
    ['interruption', ['p1-l1', 'p1-l2']],
    ['join', ['p1-l1', 'p1-l2']],
    ['join', ['p1-l3', 'p1-l4']],
    ['verse', ['p1-l5', 'p1-l6']],
  ]) {
    expect(reviews).toContainEqual(expect.objectContaining({ kind, lines }))
  }
}, 25000)
