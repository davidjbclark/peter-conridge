import { expect, test, type Locator, type Page } from '@playwright/test'
import { runnerImport } from 'vite'

test.use({ javaScriptEnabled: false, serviceWorkers: 'block' })

test('rejects a different known picture as the sample frontispiece', async ({ page }) => {
  const { module: { sample, validateBook } } = await runnerImport<typeof import('../src/book')>(
    './src/book.ts', { configFile: false })
  await page.goto('/')
  const river = sample.images.find((image) => image.id === 'river')!
  await expect(page.getByRole('img', { name: river.alt })).toHaveAttribute('src', river.src)
  const changed = { ...sample, frontispiece: 'willow' }
  expect(sample.images.some((image) => image.id === changed.frontispiece)).toBe(true)
  expect(() => validateBook(changed, sample.sections, sample.images)).toThrow(/frontispiece/i)
})

async function open(page: Page, path: string) {
  await page.goto(path)
  await expect.poll(() => page.evaluate(() => {
    document.body.getBoundingClientRect()
    return document.fonts.status
  })).toBe('loaded')
}

async function bounds(locator: Locator) {
  await expect(locator).toBeVisible()
  return locator.evaluate((node) => node.getBoundingClientRect().toJSON())
}

async function typeface(locator: Locator, family: string) {
  const style = await locator.evaluate((node) => {
    const fonts = getComputedStyle(node).fontFamily.replace(/['"]/g, '').split(/,\s*/)
    return {
      primary: fonts[0],
      fallback: fonts.at(-1),
      loaded: Array.from(document.fonts).some((face) =>
        face.family.replace(/['"]/g, '') === fonts[0] && face.status === 'loaded'),
    }
  })
  expect(style).toEqual({ primary: family, fallback: 'serif', loaded: true })
}

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`places the full frontispiece and reading links at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await open(page, '/')
    const frontispiece = page.getByRole('img', { name: /\S/ })
    expect(await frontispiece.count()).toBe(1)
    const picture = await bounds(frontispiece)
    const ratio = await frontispiece.evaluate((img: HTMLImageElement) => img.naturalWidth / img.naturalHeight)
    expect(picture.width / picture.height).toBeCloseTo(ratio, 2)
    const heading = page.getByRole('heading', { level: 1 })
    const author = page.getByText('Peter Conridge', { exact: true })
    const title = await bounds(heading)
    const byline = await bounds(author)
    const begin = page.getByRole('link', { name: 'Begin reading', exact: true })
    const link = await bounds(begin)
    await expect(begin.locator('[aria-hidden="true"]')).toBeVisible()
    await expect(page.locator('header svg[aria-hidden="true"]')).toBeVisible()
    await expect(page.locator('.ribbon[aria-hidden="true"]')).toBeVisible()
    await expect(heading.locator('em')).toHaveText('of the')
    await expect(author).toHaveCSS('text-transform', 'uppercase')
    await typeface(heading, 'Cormorant Garamond')
    await typeface(author, 'EB Garamond')
    expect(title.bottom).toBeLessThan(byline.top)
    expect(byline.bottom).toBeLessThan(link.top)
    if (viewport.width === 1440) {
      expect(title.right).toBeLessThanOrEqual(viewport.width / 2)
      expect(picture.left).toBeGreaterThan(viewport.width / 2)
      expect(picture.width).toBeGreaterThan(400)
    } else {
      expect(picture.top).toBeGreaterThan(byline.bottom)
      expect(picture.bottom).toBeLessThan(link.top)
      expect(picture.width).toBeGreaterThan(260)
    }
    await expect(frontispiece).toBeInViewport({ ratio: 1 })
    await expect(begin).toBeInViewport({ ratio: 1 })
    await expect(page.getByRole('link', { name: 'Contents' })).toBeInViewport({ ratio: 1 })
  })
}

test('opens Chapter 1 with the panorama above the heading and readable prose', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page, '/chapter/1/')
  const picture = await bounds(page.locator('article img').first())
  const heading = await bounds(page.getByRole('heading', { level: 1, name: 'Chapter 1' }))
  expect(picture.bottom).toBeLessThan(heading.top)
  await expect(page.locator('article > figure:first-child ~ h1')).toHaveCount(1)
  const prose = page.locator('article > p').first()
  await typeface(page.locator('blockquote').first(), 'EB Garamond')
  await typeface(prose, 'Literata')
  const { size, leading, measure, capital } = await prose.evaluate((node) => {
    const style = getComputedStyle(node)
    const size = parseFloat(style.fontSize)
    return {
      size, leading: parseFloat(style.lineHeight) / size,
      measure: node.getBoundingClientRect().width / size,
      capital: parseFloat(getComputedStyle(node, '::first-letter').fontSize) / size,
    }
  })
  expect(size).toBeGreaterThanOrEqual(18)
  expect(leading).toBeGreaterThanOrEqual(1.6)
  expect(leading).toBeLessThanOrEqual(1.8)
  expect(measure).toBeGreaterThanOrEqual(30)
  expect(measure).toBeLessThanOrEqual(37)
  expect(capital).toBeGreaterThan(2)
})
