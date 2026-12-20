import { expect, test, type Page } from '@playwright/test'
import { pageBounds } from '../scripts/page-bounds.mjs'

test.use({ javaScriptEnabled: false, serviceWorkers: 'block' })

const chapter = '/chapter/12/'
const phone = { width: 390, height: 844 }
const desktop = { width: 1440, height: 900 }

async function checkLayout(page: Page) {
  // Firefox with scripts disabled reports loaded but never settles fonts.ready.
  await expect.poll(() => page.evaluate(() => {
    document.body.getBoundingClientRect()
    return document.fonts.status
  })).toBe('loaded')
  const bounds = await page.evaluate(pageBounds)
  const issues = await page.evaluate(() => {
    const issues = []
    for (const item of document.querySelectorAll<HTMLElement>('h1, h2, p, li, pre, figcaption, img, a')) {
      if (item.matches('a[href^="#"]:not(:focus)')) continue
      const box = item.getBoundingClientRect()
      const style = getComputedStyle(item)
      if ((style.overflowX !== 'visible' && item.scrollWidth > item.clientWidth + 1) ||
          (style.overflowY !== 'visible' && item.scrollHeight > item.clientHeight + 1)) {
        issues.push('clipped ' + item.tagName)
      }
      if (item.matches('a')) {
        if (box.width < 44 || box.height < 44) issues.push('small target ' + item.innerText)
        const main = item.closest('main')
        if (main && !main.closest('.spread')) {
          // Align the whole column. WebKit can leave its first link offscreen
          // when scrollIntoView targets the line at the column break.
          const area = main.getBoundingClientRect()
          const stride = area.width + parseFloat(getComputedStyle(main).columnGap)
          main.scrollLeft = Math.floor((main.scrollLeft + box.left - area.left + 1) / stride) * stride
        }
        const { left, top, width, height } = item.getBoundingClientRect()
        if (!item.contains(document.elementFromPoint(left + width / 2, top + height / 2))) {
          issues.push('obscured ' + item.innerText)
        }
      }
    }
    return issues
  })
  expect([...bounds, ...issues].map((issue) => [page.url(), page.viewportSize()?.width, issue])).toEqual([])
}

async function checkContrast(page: Page) {
  const lowContrast = await page.evaluate(() => {
    function luminance(color: string) {
      const [r, g, b] = color.match(/\d+/g)!.map(Number).map((channel) => {
        const c = channel / 255
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const issues = []
    for (const item of document.querySelectorAll('body *')) {
      if (![...item.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())) continue
      const text = luminance(getComputedStyle(item).color)
      let surface = item
      while (surface.parentElement && getComputedStyle(surface).backgroundColor === 'rgba(0, 0, 0, 0)') {
        surface = surface.parentElement
      }
      const paper = luminance(getComputedStyle(surface).backgroundColor)
      const ratio = (Math.max(text, paper) + 0.05) / (Math.min(text, paper) + 0.05)
      if (ratio < 4.5) issues.push(item.tagName + ' contrast ' + ratio.toFixed(2))
    }
    return issues
  })
  expect(lowContrast).toEqual([])
}

async function tabTo(page: Page, name: RegExp | string) {
  await page.keyboard.press('Tab')
  const focus = page.locator(':focus')
  await expect(focus).toHaveAccessibleName(name)
  await expect(focus).toBeInViewport({ ratio: 1 })
  const outline = await focus.evaluate((item) => {
    const style = getComputedStyle(item)
    return style.outlineColor === 'rgba(0, 0, 0, 0)' ? 0 : parseFloat(style.outlineWidth)
  })
  expect(outline).toBeGreaterThanOrEqual(2)
  await checkContrast(page)
}

test('skips running navigation and follows the reading order by keyboard', async ({ page }) => {
  for (const [path, next] of [
    [chapter, 'Previous · Chapter 11'], ['/contents/', 'Introduction'], ['/missing/', ''], ['/', 'Begin reading'],
  ]) {
    await page.goto(path)
    await tabTo(page, /skip/i)
    await page.keyboard.press('Enter')
    await expect(page.locator('h1:focus, article:focus, main:focus')).toHaveCount(1)
    if (next) await tabTo(page, next)
  }
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/introduction\/$/)
})

for (const size of ['100%', '200%']) {
  test(`keeps the Chapter 12 heading in view after skipping at 320px with ${size} type`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    await page.goto(chapter)
    await page.evaluate((value) => { document.documentElement.style.fontSize = value }, size)
    await tabTo(page, /skip/i)
    await page.keyboard.press('Enter')
    await expect(page.locator('h1:focus, article:focus, main:focus')).toHaveCount(1)
    await expect(page.getByRole('heading', { level: 1, name: 'Chapter 12' })).toBeInViewport({ ratio: 1 })
  })
}

test('exposes named landmarks, readable contrast and selectable prose', async ({ page }) => {
  for (const path of ['/', '/contents/', '/chapter/1/', chapter, '/illustrations/']) {
    await page.goto(path)
    await expect(page.getByRole('main')).toHaveCount(1)
    await expect(page.getByRole('heading', { level: 1, name: /\S/ })).toHaveCount(1)
    const names = await page.getByRole('navigation').evaluateAll((items) => items.map((item) => item.getAttribute('aria-label')))
    expect(names.length).toBeGreaterThan(0)
    expect(names.every((name) => name?.trim()) && new Set(names).size === names.length).toBe(true)
    await expect(page.locator('article img:not([alt]), article img[alt=""]')).toHaveCount(0)
    await checkContrast(page)
  }
  await page.goto(chapter)
  await expect(page.getByRole('heading', { level: 2, name: /\S/ }).first()).toBeVisible()
  await page.locator('article p').first().dblclick()
  expect(await page.evaluate(() => window.getSelection()?.toString())).toMatch(/\S/)
})

test('keeps controls and text unclipped from 320px through desktop and enlarged type', async ({ page }) => {
  for (const path of ['/', '/contents/', '/chapter/1/', chapter, '/illustrations/']) {
    await page.goto(path)
    for (const width of [320, 390, 639, 641, 959, 961, desktop.width]) {
      await page.setViewportSize({ width, height: desktop.height })
      await checkLayout(page)
    }
    await page.setViewportSize({ width: 320, height: 568 })
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%' })
    await checkLayout(page)
  }
})

test('keeps three-digit reference and illustration numbers on the page at 320px with 200% type', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  for (const path of ['/references/', '/illustrations/']) {
    await page.goto(path)
    const list = page.locator('article ol').last()
    await list.evaluate((element: HTMLOListElement) => {
      document.documentElement.style.fontSize = '200%'
      element.start = 123
    })
    await checkLayout(page)
    // Outside markers can fall off the left edge without increasing scrollWidth.
    const marker = await list.evaluate((element: HTMLOListElement) => {
      const item = element.querySelector('li')!
      item.scrollIntoView({ inline: 'start' })
      const style = getComputedStyle(item)
      const number = getComputedStyle(item, '::marker')
      const probe = document.createElement('span')
      probe.style.cssText = 'position:absolute;visibility:hidden;white-space:pre'
      probe.style.fontSize = number.fontSize
      probe.style.fontFamily = number.fontFamily
      probe.style.fontVariantNumeric = number.fontVariantNumeric
      probe.textContent = element.start + '. '
      item.append(probe)
      const width = probe.getBoundingClientRect().width
      probe.remove()
      const box = item.getBoundingClientRect()
      const left = style.listStylePosition === 'outside' ? box.left - width : box.left
      return { display: style.display, type: style.listStyleType, left, right: left + width }
    })
    expect(marker.display).toBe('list-item')
    expect(marker.type).toBe('decimal')
    expect.soft(marker.left).toBeGreaterThanOrEqual(0)
    expect.soft(marker.right).toBeLessThanOrEqual(page.viewportSize()!.width)
  }
})

test.describe('touch', () => {
  test.use({ hasTouch: true, viewport: phone })

  test('rotates the same chapter without reload and wraps its long caption', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('link', { name: 'Contents' }).tap()
    await page.getByRole('link', { name: 'Chapter 12', exact: true }).tap()
    await expect(page).toHaveURL(/\/chapter\/12\/$/)
    const url = page.url()
    const article = await page.getByRole('article').elementHandle()
    const caption = page.locator('figcaption').first()
    await caption.scrollIntoViewIfNeeded()
    for (const size of [phone, { width: phone.height, height: phone.width }, phone]) {
      await page.setViewportSize(size)
      expect(page.url()).toBe(url)
      expect(await article.evaluate((el) => el === document.querySelector('article'))).toBe(true)
      await expect(page.getByRole('heading', { name: 'Chapter 12', level: 1 })).toBeVisible()
      expect(await caption.evaluate((item) => item.clientHeight / parseFloat(getComputedStyle(item).lineHeight)))
        .toBeGreaterThan(1.5)
      await checkLayout(page)
    }
    await page.getByRole('link', { name: 'Next · Chapter 13' }).tap()
    await expect(page).toHaveURL(/\/chapter\/13\/$/)
  })
})

test.describe('zoom', () => {
  // Emulate 200% desktop zoom: halve the CSS viewport and double the pixel density.
  test.use({ viewport: { width: desktop.width / 2, height: desktop.height / 2 }, deviceScaleFactor: 2 })

  test('reflows the book at 200% zoom', async ({ page }) => {
    for (const path of ['/', '/contents/', chapter]) {
      await page.goto(path)
      await checkLayout(page)
    }
  })
})
