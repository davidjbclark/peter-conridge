import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { expect, test as base } from '@playwright/test'
import { createPreview } from '../scripts/preview.mjs'

// Keep the actual book on an independent port from the synthetic fixtures.
const test = base.extend<{ origin: string }>({
  origin: async ({}, use) => {
    const server = createPreview('site', false).listen(0, '127.0.0.1')
    try {
      await once(server, 'listening')
      await use('http://127.0.0.1:' + (server.address() as AddressInfo).port)
    } finally {
      server.close()
    }
  },
})

const phone = { width: 390, height: 844 }
test.use({ serviceWorkers: 'block', viewport: phone, reducedMotion: 'reduce' })

test.describe(() => {
  test.use({ javaScriptEnabled: false })

  test('reads the published edition and its photographs without scripts', async ({ page, origin }) => {
    const link = (name: string) => page.getByRole('link', { name, exact: true })
    const failures: string[] = []
    await page.context().route('**/*', (route) => {
      const url = new URL(route.request().url())
      if (url.origin === origin && !/\.pdf\b/i.test(url.pathname)) return route.continue()
      failures.push('external or PDF')
      return route.abort()
    })
    page.on('response', (response) => {
      if (response.status() !== 200) failures.push(new URL(response.url()).pathname)
    })
    const cover = await page.goto(origin)
    expect((await cover!.body()).equals(readFileSync('site/index.html'))).toBe(true)
    await expect(page.getByRole('contentinfo')).toContainText('Free to read here for personal use.')
    await expect(link('Begin reading')).toHaveAttribute('href', '/introduction/')
    await expect(page.getByRole('img')).toHaveAccessibleName(/pebbles between weathered wooden boards/)
    await expect(page.getByRole('img')).toBeInViewport()
    await link('Begin reading').click()
    await expect(page).toHaveURL(origin + '/introduction/')
    await expect(page.getByRole('img')).toHaveCount(1)
    await expect(page.getByRole('img')).toHaveAccessibleName(/smiling man swimming in the river/)
    await expect(page.getByRole('img')).toBeInViewport()
    await link('Contents').click()
    await expect(page.locator('main ol a')).toHaveCount(21)
    await link('Chapter 12').click()
    await expect(page).toHaveURL(origin + '/chapter/12/')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Chapter Twelve.')
    await page.keyboard.press('Tab')
    await expect(link('Skip to content')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('main')).toBeFocused()
    await expect(page.locator('article img')).toHaveCount(41)
    await expect.poll(() => page.evaluate(() => Array.from(document.images).every((image) =>
      image.complete && image.naturalWidth > 0 && image.alt.trim() && image.currentSrc.includes('/plates/'))))
      .toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await expect(page.getByRole('contentinfo')).toHaveCount(0)
    await link('Next · Chapter 13').click()
    await expect(page).toHaveURL(origin + '/chapter/13/')
    expect(failures).toEqual([])
  })
})

test('resumes the last passage in a new reading session', async ({ browser, page, origin }) => {
  await page.goto(origin)
  await expect(page.getByRole('link', { name: 'Begin reading' })).toBeVisible()
  await page.goto(origin + '/chapter/12/?source=contents')
  await page.evaluate(() => document.fonts.ready)
  for (let turn = 0; turn < 4; turn++) await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('status')).toHaveText(/^5 of /)
  const counter = await page.getByRole('status').innerText()
  const position = await page.locator('main').evaluate(main => main.scrollLeft)
  expect(position).toBeGreaterThan(0)
  const storageState = await page.context().storageState()
  await page.close()

  const session = await browser.newContext({ storageState, baseURL: origin, viewport: phone, reducedMotion: 'reduce' })
  try {
    const reader = await session.newPage()
    const link = (name: string) => reader.getByRole('link', { name, exact: true })
    await reader.goto('/contents/')
    await reader.goto('/missing/')
    await reader.goto('/')
    await expect(link('Continue · Chapter 12')).toBeInViewport()
    await link('Continue · Chapter 12').click()
    await expect(reader).toHaveURL(origin + '/chapter/12/')
    await expect(reader.getByRole('status')).toHaveText(counter)
    await expect.poll(() => reader.locator('main').evaluate(main => main.scrollLeft)).toBe(position)
    await reader.setViewportSize({ width: 1440, height: 900 })
    await expect(reader.getByRole('status')).not.toHaveText(counter)
    await reader.reload()
    await reader.evaluate(() => document.fonts.ready)
    await reader.setViewportSize(phone)
    await expect(reader.getByRole('status')).toHaveText(counter)
    await reader.getByRole('button', { name: 'Previous page' }).click()
    await expect(reader.getByRole('status')).toHaveText(/^4 of /)
    await link('The Meeting of the Waters').click()
    await expect(link('Continue · Chapter 12')).toBeVisible()
    await reader.keyboard.press('ArrowRight')
    await expect(reader).toHaveURL(origin + '/chapter/12/')
    await expect(reader.getByRole('status')).toHaveText(/^4 of /)
    await reader.setViewportSize({ width: 1440, height: 900 })
    await link('Contents').click()
    await link('Chapter 12').click()
    await expect(reader.getByRole('status')).toHaveText(/^1 of /)
    await reader.goto('/chapter/18/')
    await link('The Meeting of the Waters').click()
    await expect(link('Continue · Chapter 18')).toHaveAttribute('href', '/chapter/18/#continue')
  } finally {
    await session.close()
  }
})

test('keeps the original reading links with unusable storage', async ({ page, origin }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  const begin = page.getByRole('link', { name: 'Begin reading' })
  await page.goto(origin)
  await page.evaluate(() => localStorage.setItem('meeting-of-the-waters:place', '//other.invalid/'))
  await page.reload()
  await expect(begin).toHaveAttribute('href', '/introduction/')
  await page.addInitScript(() => Object.defineProperty(window, 'localStorage', {
    get() { throw new DOMException('Storage disabled', 'SecurityError') },
  }))
  await page.reload()
  await begin.click()
  await expect(page).toHaveURL(origin + '/introduction/')
  await page.getByRole('link', { name: 'Contents', exact: true }).click()
  await expect(page.locator('main ol a')).toHaveCount(21)
  expect(errors).toEqual([])
})
