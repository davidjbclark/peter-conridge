import { execFileSync } from 'node:child_process'
import { expect, test } from 'vitest'

async function reader() {
  const path = '../src/book.ts'
  return import(/* @vite-ignore */ path)
}

test('refuses swapped alternatives, picture identities and changed captions at unchanged counts', async () => {
  const { sample, validateBook } = await reader()
  const check = (copy: unknown) => validateBook(copy, sample.sections, sample.images)
  expect(() => check(structuredClone(sample))).not.toThrow()
  const copy = structuredClone(sample)
  const [a, b] = copy.images
  a.alt = sample.images[1].alt
  b.alt = sample.images[0].alt
  expect(() => check(copy)).toThrow(/image|picture/i)

  const book = structuredClone(sample)
  const figures = book.sections[12].blocks.filter((block: { type: string }) => block.type === 'figure')
  const [first, second] = figures
  expect(first.image).not.toBe(second.image)
  expect(figures.some((item: { image: string }, i: number) => i > 1 && item.image === first.image)).toBe(true)
  const original = first.image
  first.image = second.image
  second.image = original
  expect(() => check(book)).toThrow(/chapter-12|picture/i)
  first.image = second.image
  second.image = sample.images[1].id
  expect(() => check(book)).not.toThrow()
  first.caption += ' Changed.'
  expect(() => check(book)).toThrow(/chapter-12|picture/i)
})

const fixture = String.raw`
import io, json, sys
from pathlib import Path
from tempfile import TemporaryDirectory
from PIL import Image
from pypdf import PdfReader
from reportlab.pdfgen.canvas import Canvas
sys.path.insert(0, "scripts")
from convert_text import convert_pdf
from extract_images import extract_page, upright

with TemporaryDirectory() as tmp:
    root = Path(tmp)
    image = Image.new("RGBA", (20, 12), (50, 100, 20, 255))
    image.putpixel((0, 0), (50, 100, 20, 0))
    image.putpixel((1, 0), (50, 100, 20, 128))
    image.save(root / "bank.png")
    source = root / "sample.pdf"
    canvas = Canvas(str(source), pagesize=(600, 800))
    canvas.setFont("Times-Italic", 12)
    canvas.drawString(72, 720, "A small boat")
    canvas.drawImage(str(root / "bank.png"), 72, 550, 200, 120, mask="auto")
    canvas.setFont("Times-Roman", 12)
    canvas.drawString(72, 500, "floated past.")
    canvas.drawImage(str(root / "bank.png"), 72, 310, 200, 120, mask="auto")
    canvas.save()
    record = convert_pdf(source, "chapter-1", "Chapter 1", root / "proof")
    objects = extract_page(PdfReader(source).pages[0])
    frames = []
    for obj in objects:
        bitmap = obj["image"]
        frames.append({"box": obj["box"], "mask": obj["mask"], "size": bitmap.size,
                       "alpha": [bitmap.getpixel((x, 0))[3] for x in range(3)]})
    ladder = Image.new("RGB", (40, 20), "red")
    ladder.paste("blue", (20, 0, 40, 20))
    exif = Image.Exif()
    exif[274] = 8
    exif[270] = "Location of the ladder"
    data = io.BytesIO()
    ladder.save(data, format="JPEG", quality=100, subsampling=0, exif=exif)
    clean = upright(data.getvalue())
    print(json.dumps({"record": record, "frames": frames, "upright": {
        "size": clean.size, "top": clean.getpixel((10, 5)), "bottom": clean.getpixel((10, 35)),
        "exif": len(clean.getexif()), "metadata": list(clean.info)}}))
`

test('keeps repeated masked photos in a split passage and orients the ladder without metadata', async () => {
  const { sample, validateBook } = await reader()
  const changed = structuredClone(sample)
  changed.images[0].alt = 'Unreviewed alternative'
  expect(() => validateBook(changed, sample.sections, sample.images)).toThrow(/image|picture/i)

  const { record, frames, upright } = JSON.parse(execFileSync('python', [
    '-B', '-X', 'utf8', '-c', fixture,
  ], { encoding: 'utf8', timeout: 20000 }))
  expect(frames).toHaveLength(2)
  for (const [index, frame] of frames.entries()) {
    expect(frame).toEqual({
      box: record.pages[0].images[index].box, mask: true, size: [20, 12], alpha: [0, 128, 255],
    })
  }
  expect(upright).toMatchObject({ size: [20, 40], exif: 0, metadata: [] })
  expect(upright.top[2]).toBeGreaterThan(245)
  expect(upright.bottom[0]).toBeGreaterThan(245)
  const path = '../scripts/image-placements.mjs'
  const { illustrate } = await import(/* @vite-ignore */ path)
  const photos = frames.map((frame: { box: number[] }, i: number) => ({
    id: 'bank-' + i, image: 'bank', page: 1, box: frame.box,
  }))
  photos[0].caption = 'The bank.'
  photos[0].credit = 'A. Artist'
  const { blocks } = illustrate(record, photos)
  expect(blocks).toMatchObject([
    { type: 'paragraph', runs: [{ em: 'A small boat' }] },
    { type: 'figure', id: 'bank-0', image: 'bank', caption: 'The bank.', credit: 'A. Artist' },
    { type: 'paragraph', runs: ['floated past.'] },
    { type: 'figure', id: 'bank-1', image: 'bank' },
  ])
  expect(blocks[3]).not.toHaveProperty('caption')
  expect(blocks[3]).not.toHaveProperty('credit')
  expect(() => illustrate(record, photos.toReversed())).toThrow(/image|placement|picture/i)
  expect(() => illustrate(record, photos.slice(0, 1))).toThrow(/image|placement|picture/i)
}, 25000)
