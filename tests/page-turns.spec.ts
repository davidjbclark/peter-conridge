import { expect, test, type Page } from '@playwright/test'

const phone = { width: 390, height: 844 }
test.use({ viewport: phone, hasTouch: true, reducedMotion: 'reduce' })

async function open(page: Page, path: string) {
  await page.goto(path)
  await page.evaluate(() => document.fonts.ready)
}

async function swipe(page: Page, dx: number, dy = 0) {
  if (page.context().browser()?.browserType().name() === 'chromium') {
    // Exercise native gesture arbitration, including pointer cancellation.
    const session = await page.context().newCDPSession(page)
    for (let i = 0; i <= 6; i++) {
      await session.send('Input.dispatchTouchEvent', {
        type: i === 0 ? 'touchStart' : i === 6 ? 'touchEnd' : 'touchMove',
        touchPoints: i === 6 ? [] : [{ x: 195 + dx * i / 5, y: 300 + dy * i / 5 }],
      })
    }
    await session.detach()
    return
  }
  // Playwright only exposes native swipes via Chromium's debugging protocol.
  const area = page.locator('main')
  const touch = { pointerType: 'touch', pointerId: 3, isPrimary: true, clientX: 195, clientY: 300 }
  await area.dispatchEvent('pointerdown', touch)
  await area.dispatchEvent('pointerup', { ...touch, clientX: 195 + dx, clientY: 300 + dy })
}

async function noVerticalScroll(page: Page) {
  expect(await page.evaluate(() => {
    window.scrollTo(0, 1000)
    const main = document.querySelector('main')!
    main.scrollTop = 1000
    return [window.scrollY, main.scrollTop, document.documentElement.scrollHeight - innerHeight]
  })).toEqual([0, 0, 0])
}

async function expectLastLine(page: Page) {
  // IntersectionObserver can report only the first fragment of a paragraph.
  await expect.poll(() => page.locator('#opposite-bank').evaluate((paragraph) => {
    const range = document.createRange()
    range.selectNodeContents(paragraph)
    const last = [...range.getClientRects()].at(-1)!
    const area = document.querySelector('main')!.getBoundingClientRect()
    return last.left >= area.left - 1 && last.right <= area.right + 1 && last.bottom <= area.bottom + 1
  })).toBe(true)
}

test('turns one page per sideways swipe and crosses section boundaries in both directions', async ({ page }) => {
  await open(page, '/')
  await swipe(page, -130)
  await page.waitForURL('/introduction/')
  await swipe(page, 130)
  await page.waitForURL('/')
  await expect(page.getByRole('link', { name: 'Begin reading' })).toBeInViewport()

  await open(page, '/chapter/1/')
  const counter = page.getByRole('status')
  await expect(counter).toHaveText(/^1 of [2-9]\d*$/)
  const total = Number((await counter.innerText()).split(' ').at(-1))
  await swipe(page, -60, -160)
  await swipe(page, -8)
  await noVerticalScroll(page)
  await expect(counter).toHaveText('1 of ' + total)
  await swipe(page, -140, 12)
  await expect(counter).toHaveText('2 of ' + total)
  await expect(page.locator('#first-landing')).not.toBeInViewport()
  await page.keyboard.press('ArrowLeft')
  await expect(page.locator('#first-landing')).toBeInViewport()
  for (let i = 2; i <= total; i++) {
    await page.getByRole('button', { name: 'Next page' }).click()
    await expect(counter).toHaveText(i + ' of ' + total)
  }
  await expectLastLine(page)
  await swipe(page, -130)
  await page.waitForURL('/chapter/2/')
  await swipe(page, 130)
  await page.waitForURL('/chapter/1/')
  await expect(counter).toHaveText(total + ' of ' + total)
  await expectLastLine(page)
})

test('fits the cover, contents, pictures and end matter into the available height', async ({ page }) => {
  for (const path of ['/', '/contents/', '/chapter/12/', '/references/', '/illustrations/', '/missing/']) {
    await open(page, path)
    for (const size of [phone, { width: 844, height: 390 }, { width: 320, height: 568 }, { width: 1440, height: 900 }]) {
      await page.setViewportSize(size)
      await noVerticalScroll(page)
      if (path === '/') {
        for (const item of ['h1', 'img', '.opening', 'footer']) {
          await expect(page.locator(item)).toBeInViewport({ ratio: 1 })
        }
      } else {
        await expect(page.getByRole('button', { name: 'Next page' })).toBeInViewport()
      }
    }
  }
})

test('reaches every photograph and contents link without vertical scrolling', async ({ page }) => {
  for (const [path, selector] of [['/chapter/12/', 'article img'], ['/contents/', 'main ol a']]) {
    await open(page, path)
    const items = page.locator(selector)
    const seen = new Set<number>()
    const counter = page.getByRole('status')
    await expect(counter).toHaveText(/^1 of \d+$/)
    const total = Number((await counter.innerText()).split(' ').at(-1))
    for (let i = 1; i <= total; i++) {
      if (i > 1) await page.keyboard.press('ArrowRight')
      await expect(counter).toHaveText(i + ' of ' + total)
      await noVerticalScroll(page)
      const visible = await items.evaluateAll((items) => {
        const area = document.querySelector('main')!.getBoundingClientRect()
        return items.flatMap((item, index) => {
          const box = item.getBoundingClientRect()
          return box.left >= area.left - 1 && box.top >= area.top - 1 &&
            box.right <= area.right + 1 && box.bottom <= area.bottom + 1 ? [index] : []
        })
      })
      for (const index of visible) seen.add(index)
    }
    expect([...seen]).toEqual(Array.from({ length: await items.count() }, (_, i) => i))
  }
})

test('groups horizontal trackpad momentum and keeps the reading position on rotation', async ({ page }) => {
  await open(page, '/contents/')
  const counter = page.getByRole('status')
  await page.evaluate(() => {
    for (const [deltaX, deltaY] of [[0, 500], [25, 0], [30, 2], [70, 0], [45, 0]]) {
      document.dispatchEvent(new WheelEvent('wheel', { deltaX, deltaY, cancelable: true }))
    }
  })
  await expect(counter).toHaveText(/^2 of /)
  const first = await page.locator('main ol a').evaluateAll((links) =>
    links.findIndex((link) => Math.abs(link.getBoundingClientRect().left -
      document.querySelector('main')!.getBoundingClientRect().left) < 1))
  expect(first).toBeGreaterThan(0)
  const passage = page.locator('main ol a').nth(first)
  await page.setViewportSize({ width: 844, height: 390 })
  await expect(passage).toBeInViewport()
  await noVerticalScroll(page)
  await passage.click()
  await expect(page).toHaveURL(new RegExp('/chapter/' + first + '/$'))
})
