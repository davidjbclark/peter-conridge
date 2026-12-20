import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { chromium, firefox, webkit } from '@playwright/test'
import { load } from 'cheerio'
import { createPreview } from './preview.mjs'
import { pageBounds } from './page-bounds.mjs'
import { checkTransfers, pagePictures } from './transfer-budget.mjs'

const chapter = '/chapter/12/'
const desktop = { width: 1440, height: 900 }
const phone = { width: 390, height: 844 }
const titles = ['Introduction', ...Array.from({ length: 18 }, (_, i) => 'Chapter ' + (i + 1)),
  'References', 'Illustrations']
const paths = titles.map((title) => '/' + title.toLowerCase().replace(' ', '/') + '/')

class ReaderError extends Error {}
function check(ok, reason) {
  if (!ok) throw new ReaderError(reason)
}

async function until(test) {
  const limit = Date.now() + 12_000
  while (!await test()) {
    check(Date.now() < limit, 'bounded wait')
    await pause(80)
  }
}

async function fonts(page) {
  // Firefox can leave fonts.ready pending when scripting is disabled.
  await until(() => page.evaluate(() => {
    document.body.getBoundingClientRect()
    return document.fonts.status === 'loaded'
  }))
}

async function open(page, path, destination = path, status = 200) {
  const response = await page.goto(path)
  check(response?.status() === status && new URL(page.url()).pathname === destination, 'route')
}

async function follow(page, name, path) {
  await page.getByRole('link', { name, exact: true }).first().click()
  await page.waitForURL((url) => url.pathname === path)
}

async function layout(page) {
  await fonts(page)
  await until(() => page.evaluate(() =>
    Array.from(document.images).every((image) => image.complete && image.naturalWidth > 0)))
  check(!(await page.evaluate(pageBounds)).length, 'page bounds')
  const issue = await page.evaluate(() => {
    const width = document.documentElement.clientWidth
    if (document.documentElement.scrollWidth > width) return 'page width'
    // Source candidates have no layout boxes. The larger-copy link is a
    // compact-view control. Every actual manuscript node must remain visible.
    for (const node of document.querySelectorAll('article, article *:not(source)')) {
      if (node.matches('a.larger') && matchMedia('(scripting: enabled)').matches) continue
      const box = node.getBoundingClientRect()
      if (!node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) ||
          node.closest('[hidden], [inert], [aria-hidden="true" i]') || !box.width || !box.height ||
          parseFloat(getComputedStyle(node).fontSize) === 0) return 'hidden manuscript'
    }
    for (const node of document.querySelectorAll('a,h1,h2,li,p,pre,img,figcaption,footer')) {
      if (node.matches('a[href^="#"]:not(:focus)') || !node.getClientRects().length) continue
      const box = node.getBoundingClientRect()
      if (node.matches('a') && (box.width < 44 || box.height < 44)) return 'touch target'
      if (node.matches('img') && (!node.complete || !node.naturalWidth || !node.alt.trim() ||
          box.width > Number(node.getAttribute('width')) + 1 ||
          Math.abs(box.height - box.width * Number(node.getAttribute('height')) / Number(node.getAttribute('width'))) > 1 ||
          getComputedStyle(node).objectFit !== 'contain')) return 'picture dimensions or alternative'
    }
    // List-item boxes exclude outside markers. Measure the printed number
    // with each list's actual start and the browser's marker typography.
    for (const list of document.querySelectorAll('article ol')) {
      const probes = Array.from(list.children, (item, index) => {
        const style = getComputedStyle(item, '::marker')
        const probe = document.createElement('span')
        probe.style.cssText = 'position:absolute;visibility:hidden;white-space:pre'
        probe.style.fontSize = style.fontSize
        probe.style.fontFamily = style.fontFamily
        probe.style.fontVariantNumeric = style.fontVariantNumeric
        probe.textContent = (list.start + index) + '. '
        return probe
      })
      probes.forEach((probe, index) => list.children[index].append(probe))
      const clipped = probes.some((probe) => {
        const item = probe.parentElement
        const style = getComputedStyle(item)
        const size = probe.getBoundingClientRect().width
        const main = list.closest('main')
        const step = main.getBoundingClientRect().width + parseFloat(getComputedStyle(main).columnGap)
        const left = (item.getClientRects()[0].left + main.scrollLeft) % step -
          (style.listStylePosition === 'outside' ? size : 0)
        return style.display !== 'list-item' || style.listStyleType !== 'decimal' ||
          !size || left < 0 || left + size > width
      })
      probes.forEach((probe) => probe.remove())
      if (clipped) return 'list numbering'
    }
    const footer = document.querySelector('footer')
    if (location.pathname === '/') {
      if (!footer?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) ||
          !footer.innerText.includes('except where permitted by law')) return 'reading notice'
    } else if (footer) return 'repeated reading notice'
    return null
  })
  check(!issue, issue)
}

async function journey(page) {
  await open(page, '/')
  await follow(page, 'Begin reading', paths[0])
  await follow(page, 'Next · Chapter 1', paths[1])
  await follow(page, 'The Meeting of the Waters', '/')
  await follow(page, 'Contents', '/contents/')
  check(JSON.stringify(await page.locator('main ol a').allTextContents()) === JSON.stringify(titles), 'contents')
  for (const [i, path] of paths.entries()) {
    await follow(page, titles[i], path)
    check(await page.locator('article h1').count() === 1, 'source heading')
    await open(page, path)
    await layout(page)
    for (const [rel, expected] of [['prev', paths[i - 1]], ['next', paths[i + 1]]]) {
      if (expected) check(await page.locator('a[rel="' + rel + '"]').getAttribute('href') === expected, 'neighbour')
    }
    await follow(page, 'Contents', '/contents/')
  }
  await follow(page, 'Chapter 9', paths[9])
  await follow(page, 'Next · Chapter 10', paths[10])
  await page.reload()
  await page.goBack()
  check(new URL(page.url()).pathname === paths[9], 'browser history')
  await follow(page, 'Previous · Chapter 8', paths[8])
  await follow(page, 'Contents', '/contents/')
  await follow(page, 'Chapter 18', paths[18])
  await follow(page, 'Next · References', paths[19])
  await follow(page, 'Next · Illustrations', paths[20])
  await follow(page, 'Cover', '/')
  for (const [from, to] of [['books', '/contents/'], ['about', paths[0]], ['blog', '/'],
    ['the-meeting-of-the-waters', paths[1]]]) {
    for (const suffix of ['', '/']) await open(page, '/' + from + suffix, to)
  }
  for (const path of ['/unknown-place/', '/chapter/0/', '/chapter/19/']) {
    await open(page, path, path, 404)
    await follow(page, 'Contents', '/contents/')
  }
}

async function pageTurns(page) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page, '/')
  for (const photo of ['home-cover-626', 'home-avatar-690']) {
    check(await page.locator('img').count() === 1 &&
      await page.locator('picture source').first().evaluate((node, file) =>
        node.srcset.includes('/plates/' + file + '.webp'), photo), 'opening photograph')
    if (photo === 'home-cover-626') {
      await page.keyboard.press('ArrowRight')
      await page.waitForURL(paths[0])
    }
  }
  await open(page, chapter)
  await fonts(page)
  check(!(await page.evaluate(pageBounds)).length, 'paged layout')
  const counter = page.getByRole('status')
  check((await counter.innerText()).startsWith('1 of '), 'first page')
  await page.getByRole('button', { name: 'Next page' }).tap()
  await until(() => page.evaluate(() => {
    const main = document.querySelector('main')
    const stride = main.getBoundingClientRect().width + parseFloat(getComputedStyle(main).columnGap)
    return !scrollY && !main.scrollTop && Math.abs(main.scrollLeft - stride) < 1
  }))
  check((await counter.innerText()).startsWith('2 of '), 'second page')
  await page.keyboard.press('ArrowLeft')
  await until(() => page.evaluate(() => !document.querySelector('main').scrollLeft))
}

async function appearance(page) {
  await open(page, '/')
  for (const size of [desktop, phone]) {
    await page.setViewportSize(size)
    await layout(page)
    const image = await page.locator('.frontispiece img').boundingBox()
    const title = await page.locator('h1').boundingBox()
    const link = await page.locator('.opening a').first().boundingBox()
    check(size === desktop ? image.x > size.width / 2 && image.width > 400 :
      title.y + title.height < image.y && image.y + image.height < link.y, 'cover composition')
    check(link.y + link.height < size.height && await page.locator('.ribbon').isVisible(), 'cover access')
  }
  await open(page, paths[1])
  await layout(page)
  const picture = await page.locator('article img').first().boundingBox()
  const heading = await page.locator('h1').boundingBox()
  check(picture.y + picture.height <= heading.y, 'panorama order')
  check(await page.locator('article > p').first().evaluate((node) =>
    getComputedStyle(node).fontFamily.includes('Literata')), 'body type')
  await page.getByRole('link', { name: 'Contents', exact: true }).first().tap()
  await page.getByRole('link', { name: 'Chapter 12', exact: true }).tap()
  await page.waitForURL(chapter)
  const article = await page.locator('article').elementHandle()
  for (const width of [390, 844, 390, 320, 639, 641, 799, 801, 959, 961, 1440]) {
    await page.setViewportSize({ width, height: width === 844 ? 390 : 844 })
    await layout(page)
    check(await article.evaluate((node) => node === document.querySelector('article')), 'rotation')
  }
  await page.setViewportSize({ width: 320, height: 568 })
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%' })
  await layout(page)
  await page.keyboard.press('Tab')
  check(await page.locator('a.skip:focus').isVisible() &&
    await page.evaluate(() => parseFloat(getComputedStyle(document.activeElement).outlineWidth) >= 2), 'keyboard focus')
  await page.keyboard.press('Enter')
  check(await page.locator('main:focus').count() === 1, 'skip link')
  check(await page.evaluate(() => {
    function luminance(colour) {
      const [r, g, b] = colour.match(/\d+/g).map((channel) => {
        const c = Number(channel) / 255
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    for (const node of document.querySelectorAll('body *')) {
      if (![...node.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim())) continue
      let surface = node
      while (surface.parentElement && getComputedStyle(surface).backgroundColor === 'rgba(0, 0, 0, 0)') {
        surface = surface.parentElement
      }
      const a = luminance(getComputedStyle(node).color)
      const b = luminance(getComputedStyle(surface).backgroundColor)
      if ((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) < 4.5) return false
    }
    return true
  }), 'contrast')
  await page.locator('article > p').first().dblclick()
  check(await page.evaluate(() => Boolean(window.getSelection()?.toString().trim())), 'selectable text')
  for (const path of ['/references/', '/illustrations/']) {
    await open(page, path)
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%' })
    await layout(page)
  }
}

async function fallback(page) {
  await page.route('**/chapter/12/', async (route) => {
    const response = await route.fetch()
    const body = (await response.text()).replaceAll('image/webp', 'image/x-unsupported')
    await route.fulfill({ response, body })
  })
  await open(page, chapter)
  await layout(page)
  const details = await page.locator('picture.detail img').evaluateAll((images) =>
    images.length > 0 && images.every((image) => image.loading === 'lazy' && image.currentSrc === image.src))
  check(details, 'fallback selection')
  const large = page.locator('a.larger').first()
  if (await large.count()) {
    check(await large.isVisible(), 'larger picture access')
    const href = await large.getAttribute('href')
    await large.tap()
    await page.waitForURL(href)
    await until(() => page.locator('img').first().evaluate((node) => node.complete && node.naturalWidth > 0))
  }
}

async function photoFailure(page) {
  const pending = Promise.withResolvers()
  let delayed = false
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() !== 'image') return route.fallback()
    delayed = true
    await pending.promise
    await route.abort()
  })
  const image = page.locator('article img').first()
  let reserved
  try {
    await page.goto(paths[1], { waitUntil: 'domcontentloaded' })
    await until(() => delayed)
    await fonts(page)
    reserved = await image.boundingBox()
    check(reserved.height > 0 && await image.getAttribute('alt'), 'delayed photograph')
  } finally {
    pending.resolve()
  }
  await page.waitForLoadState('load')
  check(Math.abs((await image.boundingBox()).height - reserved.height) < 1 &&
    await image.evaluate((node) => node.complete && !node.naturalWidth) &&
    await page.locator('article > p').first().isVisible(), 'failed photograph')
  await follow(page, 'Next · Chapter 2', paths[2])
}

async function cold(page, root, path, mode) {
  const started = []
  const pending = new Set()
  let activity = Date.now()
  page.on('request', (request) => {
    started.push(request)
    pending.add(request)
  })
  for (const event of ['requestfinished', 'requestfailed']) {
    page.on(event, (request) => {
      pending.delete(request)
      activity = Date.now()
    })
  }
  await open(page, path)
  await fonts(page)
  activity = Date.now()
  await until(() => !pending.size && Date.now() - activity >= 500)
  check(await page.evaluate(() => scrollY === 0), 'initial scroll')
  const requests = await Promise.all(started.map(async (request) => {
    check(!request.failure() && (await request.response())?.status() === 200, 'unexpected transfer')
    const sizes = await request.sizes()
    return { path: new URL(request.url()).pathname, type: request.resourceType(),
      bodyBytes: sizes.responseBodySize, headerBytes: sizes.responseHeadersSize }
  }))
  const $ = load(readFileSync(join(root, path, 'index.html'), 'utf8'))
  const sizes = checkTransfers($, pagePictures($, new URL(page.url())), { path, requests })
  const source = await page.locator('img').first().evaluate((node) => node.currentSrc)
  check(source.endsWith('.webp') && requests.some((item) => item.path === new URL(source).pathname), 'opening WebP')
  if (mode === 'off') {
    if (path === '/') await follow(page, 'Begin reading', paths[0])
    else await follow(page, 'Next · Chapter 13', paths[13])
  }
  return sizes
}

async function runEngine(engine, baseURL, root, identity) {
  const browser = await engine.launch()
  const checks = []
  let step = 'reading'
  const pass = (name, extra) => checks.push({ ...identity, browser: engine.name(), name, status: 'passed', ...extra })
  async function visit(viewport, mode, exercise, deviceScaleFactor = 1) {
    const context = await browser.newContext({ baseURL, viewport, deviceScaleFactor, javaScriptEnabled: mode === 'on',
      serviceWorkers: 'block', hasTouch: viewport.width === phone.width })
    try {
      let blocked = false
      await context.route('**/*', (route) => {
        const url = new URL(route.request().url())
        if (url.origin === baseURL && !/\.pdf\b/i.test(decodeURIComponent(url.pathname))) return route.continue()
        blocked = true
        return route.abort()
      })
      context.on('response', (response) => {
        if (/application\/pdf/i.test(response.headers()['content-type'])) blocked = true
      })
      const page = await context.newPage()
      page.setDefaultTimeout(12_000)
      const result = await exercise(page)
      check(!blocked, 'external or PDF request')
      return result
    } finally {
      await context.close()
    }
  }
  try {
    await visit(desktop, 'off', journey)
    await visit(phone, 'on', pageTurns)
    pass('reading')
    step = 'layout'
    await visit(phone, 'off', appearance)
    pass('layout')
    pass('accessibility')
    pass('rights')
    step = 'zoom'
    // Desktop at 200% zoom has half the CSS viewport and twice the density.
    await visit({ width: 720, height: 450 }, 'off', async (page) => {
      for (const path of ['/', '/contents/', chapter]) {
        await open(page, path)
        check(await page.evaluate(() => devicePixelRatio === 2), 'zoom density')
        await layout(page)
      }
    }, 2)
    pass('zoom')
    step = 'photos'
    await visit(phone, 'off', photoFailure)
    await visit(phone, 'off', fallback)
    pass('photos')
    for (const viewport of [desktop, phone]) {
      for (const path of ['/', chapter]) {
        for (const mode of ['on', 'off']) {
          step = `cold ${path} ${viewport.width} ${mode}`
          pass(step, await visit(viewport, mode, (page) => cold(page, root, path, mode)))
        }
      }
    }
    return checks
  } catch (error) {
    const reason = error instanceof ReaderError ? error.message : 'browser operation'
    throw new Error(`${engine.name()} ${step} failed during ${reason}`)
  } finally {
    await browser.close()
  }
}

export async function browserChecks(root, identity) {
  const server = createPreview(root)
  server.listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    const origin = 'http://127.0.0.1:' + server.address().port
    const results = await Promise.allSettled([chromium, firefox, webkit].map((engine) =>
      runEngine(engine, origin, root, identity)))
    const failed = results.find((result) => result.status === 'rejected')
    if (failed) throw failed.reason
    return results.flatMap((result) => result.value)
  } finally {
    server.close()
  }
}
