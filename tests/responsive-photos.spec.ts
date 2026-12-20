import { expect, test, type Locator, type Page } from '@playwright/test'
import sharp from 'sharp'

const phone = { width: 390, height: 844 }
const desktop = { width: 1440, height: 900 }
const chapter = '/chapter/12/'

// naturalWidth is density-corrected for srcset. Inspect the selected file.
async function selected(page: Page, image: Locator) {
  await image.scrollIntoViewIfNeeded()
  await expect.poll(() => image.evaluate((img: HTMLImageElement) =>
    img.complete && img.naturalWidth > 0)).toBe(true)
  const { url, width, height, fit } = await image.evaluate((img: HTMLImageElement) => {
    const rect = img.getBoundingClientRect()
    return { url: img.currentSrc, width: rect.width, height: rect.height, fit: getComputedStyle(img).objectFit }
  })
  expect(new URL(url).origin).toBe(new URL(page.url()).origin)
  const response = await page.request.get(url)
  expect(response.ok()).toBe(true)
  const bytes = await response.body()
  const metadata = await sharp(bytes).metadata()
  expect(width).toBeGreaterThan(0)
  expect(width).toBeLessThanOrEqual(metadata.width + 1)
  expect(Math.abs(height - width * metadata.height / metadata.width)).toBeLessThan(1)
  expect(fit).not.toBe('cover')
  return { ...metadata, bytes, type: response.headers()['content-type'] }
}

for (const viewport of [phone, desktop]) {
  test(`selects uncropped WebP cover and panorama at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport)
    for (const [path, width, height] of [['/', 960, 720], ['/chapter/1/', 720, 360]] as const) {
      await page.goto(path)
      const image = page.locator('figure img').first()
      const file = await selected(page, image)
      expect(file.format).toBe('webp')
      expect(file.type).toBe('image/webp')
      expect(file.width).toBeLessThanOrEqual(width)
      expect(file.width <= 450).toBe(viewport === phone)
      await expect(image).toHaveAttribute('width', String(width))
      await expect(image).toHaveAttribute('height', String(height))
      expect(await image.getAttribute('loading')).not.toBe('lazy')
      expect(await page.locator('picture source[type="image/webp"][sizes]').first()
        .getAttribute('srcset')).toMatch(/\d+w,\s*\S+\s+\d+w/)
      if (path !== '/') {
        const { data, info } = await sharp(file.bytes).extractChannel('alpha').raw().toBuffer({ resolveWithObject: true })
        expect(data[0]).toBe(0)
        expect(data[Math.floor(info.height / 2) * info.width + Math.floor(info.width / 2)]).toBe(255)
      }
    }
  })
}

test('uses a compatible fallback and keeps a small portrait at natural size', async ({ page }) => {
  await page.setViewportSize(desktop)
  // Emulate a decoder without WebP support before the preload scanner runs.
  await page.route('**/chapter/12/', async (route) => {
    const response = await route.fetch()
    const body = (await response.text()).replaceAll('image/webp', 'image/x-unsupported')
    await route.fulfill({ response, body })
  })
  await page.goto(chapter)
  const image = page.locator('#water-level img')
  const file = await selected(page, image)
  expect(file.format).toMatch(/^(svg|png|jpeg)$/)
  expect(file.height).toBeGreaterThan(file.width)
  expect(file.width).toBeLessThan(390)
  await expect(image).toHaveAttribute('width', String(file.width))
  await expect(image).toHaveAttribute('height', String(file.height))
  const later = page.locator('article figure:not(:first-of-type) img')
  await expect(later).toHaveCount(7)
  expect(await later.evaluateAll((images) => images.every((image) => image.getAttribute('loading') === 'lazy')))
    .toBe(true)
})

test.describe('script-free reading', () => {
  test.use({ javaScriptEnabled: false, viewport: desktop })

  test('loads compact chapter details when native lazy loading is unavailable', async ({ page }) => {
    await page.goto(chapter)
    const detail = await selected(page, page.locator('#back-cover img'))
    expect(detail.format).toBe('webp')
    expect(detail.width).toBeLessThan(720)
    expect(detail.bytes.length).toBeLessThanOrEqual(14_000)
    expect(detail.hasAlpha).toBe(true)
  })

  test('reserves space and keeps reading links usable during and after image failure', async ({ page }) => {
    await page.setViewportSize(phone)
    let waiting = 0
    const pending = Promise.withResolvers<void>()
    await page.route('**/*', async (route) => {
      if (route.request().resourceType() !== 'image') return route.continue()
      waiting++
      await pending.promise
      await route.abort()
    })
    await page.goto(chapter, { waitUntil: 'domcontentloaded' })
    await expect.poll(() => waiting).toBeGreaterThan(0)
    const image = page.locator('#morning img')
    const caption = page.locator('#morning figcaption')
    const prose = page.locator('#willow-note')
    const next = page.getByRole('link', { name: 'Next · Chapter 13' })
    async function checkReading() {
      await expect(image).toHaveAccessibleName(/empty timber landing/)
      const bounds = (await image.boundingBox())!
      expect(bounds.height).toBeGreaterThan(120)
      expect(bounds.width / bounds.height).toBeCloseTo(2, 2)
      await expect(caption).toBeVisible()
      await expect(caption).toContainText('last post has settled into the mud')
      await expect(prose).toBeVisible()
      await expect(prose).toContainText('white triangle')
      await expect(next).toBeVisible()
      return bounds.height
    }
    const reserved = await checkReading().finally(pending.resolve)
    await page.waitForLoadState('load')
    expect(await image.evaluate((img: HTMLImageElement) => img.complete && !img.naturalWidth)).toBe(true)
    expect(await checkReading()).toBeCloseTo(reserved, 1)
    await next.click()
    await expect(page).toHaveURL(/\/chapter\/13\/$/)
  })
})
