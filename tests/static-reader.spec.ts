import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { expect, test } from '@playwright/test'
import { createPreview } from '../scripts/preview.mjs'

test.use({ javaScriptEnabled: false, serviceWorkers: 'block', viewport: { width: 390, height: 844 } })

test('reads the published edition and its photographs without scripts', async ({ page }) => {
  // Keep the actual book on an independent port from the synthetic fixtures.
  const server = createPreview('site', false).listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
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
    await expect(page.getByRole('contentinfo')).toContainText('Free to read here for personal use.')
    await link('Next · Chapter 13').click()
    await expect(page).toHaveURL(origin + '/chapter/13/')
    expect(failures).toEqual([])
  } finally {
    server.close()
  }
})
