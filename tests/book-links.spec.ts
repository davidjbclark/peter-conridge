import { expect, test as base, type Page } from '@playwright/test'

const test = base.extend({
  page: async ({ page, baseURL }, use) => {
    const origin = new URL(baseURL!).origin
    const forbidden: string[] = []
    await page.context().route('**/*', (route) => {
      const url = new URL(route.request().url())
      if (url.origin !== origin || /\.pdf\b/i.test(decodeURIComponent(url.pathname))) {
        forbidden.push(url.href)
        return route.abort()
      }
      return route.continue()
    })
    page.on('response', (response) => {
      if (/application\/pdf/i.test(response.headers()['content-type'] ?? '')) {
        forbidden.push(response.url())
      }
    })
    await use(page)
    expect(forbidden).toEqual([])
  },
})

test.use({ javaScriptEnabled: false, serviceWorkers: 'block' })

const book = 'The Meeting of the Waters'
const passages = [
  'We fished the boat out', 'we measured the page', 'The baker knew the mark',
  'our tallest boots', 'A length of plaited twine', 'a dog called Button',
  'we brushed the moss', 'balancing a paintbox', 'a photograph of two pairs of boots',
  'May was the painter’s aunt', 'a long strip of drawing paper', 'a white triangle',
  'the salt cellar', 'an iron eye', 'a china cup', 'a family of woodlice',
  'I found a ten pence piece', 'the names of three passengers',
]
const sections = [
  { title: 'Introduction', path: '/introduction/', text: 'A paper boat drifted beneath the willow.' },
  ...passages.map((text, i) => ({ title: `Chapter ${i + 1}`, path: `/chapter/${i + 1}/`, text })),
  { title: 'References', path: '/references/', text: 'entries for the first week in March' },
  { title: 'Illustrations', path: '/illustrations/', text: 'The turn of the river beyond the landing.' },
]

function link(page: Page, name: string) {
  return page.getByRole('link', { name, exact: true })
}

async function open(page: Page, path: string, destination = path, status = 200) {
  const response = await page.goto(path)
  expect({ path: new URL(page.url()).pathname, status: response?.status() })
    .toEqual({ path: destination, status })
}

async function cover(page: Page) {
  expect(new URL(page.url()).pathname).toBe('/')
  await expect(page.locator('h1')).toHaveText(book)
  await expect(page.getByText('Peter Conridge', { exact: true })).toBeVisible()
}

async function contents(page: Page) {
  expect(new URL(page.url()).pathname).toBe('/contents/')
  await expect(page.locator('h1')).toHaveText('Contents')
  await expect(page.locator('main ol a')).toHaveText(sections.map(({ title }) => title))
}

async function section(page: Page, index: number) {
  const { title, path, text } = sections[index]
  expect(new URL(page.url()).pathname).toBe(path)
  await expect(page.locator('h1')).toHaveText(title)
  await expect(page.locator('article')).toContainText(text, { useInnerText: true })
}

test('opens every section directly and from the ordered contents', async ({ page }) => {
  await open(page, '/')
  await link(page, 'Contents').click()
  await contents(page)
  for (const [i, { path, title }] of sections.entries()) {
    await link(page, title).click()
    await section(page, i)
    await open(page, path)
    await section(page, i)
    const previous = sections[i - 1]
    const next = sections[i + 1]
    if (previous) await expect(link(page, `Previous · ${previous.title}`)).toHaveAttribute('href', previous.path)
    if (next) await expect(link(page, `Next · ${next.title}`)).toHaveAttribute('href', next.path)
    await link(page, 'Contents').first().click()
  }
  await contents(page)
})

test('reads without scripts through history and end matter back to the cover', async ({ page }) => {
  await open(page, '/')
  await cover(page)
  await link(page, 'Begin reading').click()
  await section(page, 0)
  await link(page, 'Next · Chapter 1').click()
  await section(page, 1)
  await link(page, book).click()
  await cover(page)
  await link(page, 'Contents').click()
  await link(page, 'Chapter 9').click()
  await section(page, 9)
  await link(page, 'Next · Chapter 10').click()
  await section(page, 10)
  await page.reload()
  await section(page, 10)
  await page.goBack()
  await section(page, 9)
  await link(page, 'Previous · Chapter 8').click()
  await section(page, 8)
  await link(page, 'Contents').click()
  await link(page, 'Chapter 18').click()
  await section(page, 18)
  await link(page, 'Next · References').click()
  await section(page, 19)
  await link(page, 'Next · Illustrations').click()
  await section(page, 20)
  const last = page.getByRole('navigation', { name: 'Reading order' })
  await last.getByRole('link', { name: 'Contents' }).click()
  await contents(page)
  await page.goBack()
  await section(page, 20)
  await last.getByRole('link', { name: 'Cover' }).click()
  await cover(page)
})

test('resolves both slash variants of all legacy bookmarks', async ({ page }) => {
  for (const slash of ['/', '']) {
    await open(page, '/books' + slash, '/contents/')
    await contents(page)
    await open(page, '/the-meeting-of-the-waters' + slash, '/chapter/1/')
    await section(page, 1)
    await open(page, '/about' + slash, '/introduction/')
    await section(page, 0)
    await open(page, '/blog' + slash, '/')
    await cover(page)
  }
})

test('returns a real 404 with a working path back to contents', async ({ page }) => {
  for (const path of ['/unknown-place/', '/chapter/0/', '/chapter/19/']) {
    await open(page, path, path, 404)
    const recovery = link(page, 'Contents')
    expect(await recovery.count()).toBeGreaterThan(0)
    await recovery.first().click()
    await contents(page)
  }
})
