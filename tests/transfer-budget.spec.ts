import { expect, test, type Request } from '@playwright/test'

const views = [{ width: 390, height: 844 }, { width: 1440, height: 900 }]
const checker = '../scripts/check-links.mjs'

for (const viewport of views) {
  for (const javaScriptEnabled of [true, false]) {
    test.describe('cold reader', () => {
      test.use({ viewport, javaScriptEnabled, serviceWorkers: 'block' })

      for (const path of ['/', '/chapter/12/']) {
        const mode = javaScriptEnabled ? 'on' : 'off'
        test(`measures ${path} at ${viewport.width}x${viewport.height} with scripts ${mode}`, async ({
          context, page, baseURL,
        }, info) => {
          // Each Playwright test starts with an isolated, empty browser cache.
          const origin = new URL(baseURL!).origin
          const forbidden: string[] = []
          await context.route('**/*', (route) => {
            const url = new URL(route.request().url())
            if (url.origin !== origin || /\.pdf\b/i.test(decodeURIComponent(url.pathname))) {
              forbidden.push(url.pathname)
              return route.abort()
            }
            return route.continue()
          })

          const started: Request[] = []
          const pending = new Set<Request>()
          let lastActivity = Date.now()
          context.on('request', (request) => {
            started.push(request)
            pending.add(request)
            lastActivity = Date.now()
          })
          function finished(request: Request) {
            pending.delete(request)
            lastActivity = Date.now()
          }
          context.on('requestfinished', finished)
          context.on('requestfailed', finished)
          await page.goto(path, { waitUntil: 'load' })
          await expect.poll(() => page.evaluate(() => {
            document.body.getBoundingClientRect()
            return document.fonts.status
          })).toBe('loaded')
          lastActivity = Date.now()
          await expect.poll(() => pending.size === 0 && Date.now() - lastActivity >= 500,
            { timeout: 10000, intervals: [100] }).toBe(true)
          expect(await page.evaluate(() => window.scrollY)).toBe(0)
          expect(forbidden).toEqual([])
          expect(started.length).toBeGreaterThan(0)

          const requests = await Promise.all(started.map(async (request) => {
            expect(request.failure()).toBeNull()
            const response = await request.response()
            expect(response?.status()).toBe(200)
            const sizes = await request.sizes()
            expect(sizes.responseBodySize).toBeGreaterThan(0)
            expect(sizes.responseHeadersSize).toBeGreaterThan(0)
            return {
              path: new URL(request.url()).pathname,
              type: request.resourceType(),
              bodyBytes: sizes.responseBodySize,
              headerBytes: sizes.responseHeadersSize,
            }
          }))
          expect(requests[0]).toMatchObject({ path, type: 'document' })
          if (path !== '/') {
            const opening = await page.locator('article img').first().evaluate((img: HTMLImageElement) => img.currentSrc)
            expect(requests.some((item) => item.path === new URL(opening).pathname)).toBe(true)
          }
          const { checkLinks } = await import(checker)
          const root = info.project.metadata.previewRoot ?? 'build/preview'
          expect(() => checkLinks(root, { path, requests })).not.toThrow()

          if (!javaScriptEnabled) {
            const name = path === '/' ? 'Begin reading' : 'Next · Chapter 13'
            await page.getByRole('link', { name }).click()
            await expect(page).toHaveURL(path === '/' ? /\/introduction\/$/ : /\/chapter\/13\/$/)
            expect(forbidden).toEqual([])
          }
        })
      }
    })
  }
}
