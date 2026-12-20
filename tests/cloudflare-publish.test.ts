import { existsSync, readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { parse } from 'yaml'
import { readRoutes } from '../scripts/routes.mjs'

const hosts = ['peterconridge.co.uk', 'www.peterconridge.co.uk']
const sha = 'a'.repeat(40)
const run = {
  GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'push', GITHUB_REPOSITORY: 'davidjbclark/peter-conridge',
  GITHUB_REF: 'refs/heads/main', GITHUB_REF_PROTECTED: 'true', GITHUB_SHA: sha,
  GH_TOKEN: 'example-github', CLOUDFLARE_ACCOUNT_ID: 'b'.repeat(32), CLOUDFLARE_API_TOKEN: 'example-worker',
}
const chapter = '/chapter/12/'
const photos = ['/plates/home-cover-626.webp', '/plates/home-avatar-690.webp']
const missing = '/chapter/19/'
const { files, redirects } = readRoutes('site')
const json = (path: string) => JSON.parse(readFileSync(path, 'utf8'))

test('pins the existing Worker and only the reviewed static directory', () => {
  expect(existsSync('wrangler.json'), 'explicit configuration for the existing Worker').toBe(true)
  expect(json('wrangler.json')).toEqual({
    name: 'peter-conridge-reader', compatibility_date: '2026-01-01', workers_dev: true, preview_urls: false,
    assets: { directory: './site', html_handling: 'auto-trailing-slash', not_found_handling: '404-page' },
  })
  expect(json('deploy/package.json').dependencies).toEqual({ wrangler: '4.176.0' })
  const wrangler = json('deploy/package-lock.json').packages['node_modules/wrangler']
  expect(wrangler.version).toBe('4.176.0')
  expect(wrangler.integrity).toMatch(/^sha512-/)
})

async function publisher() {
  const { jobs } = parse(readFileSync('.github/workflows/book-checks.yml', 'utf8'))
  expect(jobs.publish?.steps.at(-1).run, 'publish only through the checked entry point')
    .toBe('node scripts/cloudflare-publish.mjs')
  const path = '../scripts/cloudflare-publish.mjs'
  return (await import(/* @vite-ignore */ path)).publish
}

// No real subprocess, tokens, network or waiting in the release rehearsal.
function fixture() {
  const state = {
    main: sha, checkout: { sha, clean: true }, log: [] as string[], broken: '', failUpload: false,
  }
  const services = {
    checkout: () => {
      state.log.push('checkout')
      return state.checkout
    },
    execute: (exe: string, args: string[], { env }: { env: NodeJS.ProcessEnv }) => {
      state.log.push('upload')
      expect(exe).toBe(process.execPath)
      expect(args).toEqual(['deploy/node_modules/wrangler/bin/wrangler.js', 'deploy', '--config', 'wrangler.json'])
      expect(env.GH_TOKEN).toBeUndefined()
      expect(env.CLOUDFLARE_API_TOKEN).toBe(run.CLOUDFLARE_API_TOKEN)
      expect(env.CLOUDFLARE_ACCOUNT_ID).toBe(run.CLOUDFLARE_ACCOUNT_ID)
      if (state.failUpload) throw new Error('Synthetic upload failed')
    },
    wait: async () => {},
    fetch: async (input: string | URL, init: RequestInit) => {
      const url = new URL(input)
      const { href, hostname, pathname } = url
      if (href === 'https://api.github.com/repos/davidjbclark/peter-conridge/git/ref/heads/main') {
        state.log.push('main')
        expect(new Headers(init.headers).get('authorization')).toBe('Bearer ' + run.GH_TOKEN)
        return Response.json({ ref: 'refs/heads/main', object: { type: 'commit', sha: state.main } })
      }
      expect(hosts).toContain(hostname)
      expect(url.protocol).toBe('https:')
      expect(init.redirect).toBe('manual')
      expect(new Headers(init.headers).has('authorization')).toBe(false)
      state.log.push(href)
      if (href === state.broken) {
        if (redirects.has(pathname)) return Response.redirect('https://example.invalid/', 301)
        return new Response('Unexpected content', { status: 200 })
      }
      const destination = redirects.get(pathname)
      if (destination) {
        const location = hostname === hosts[0] ? destination : new URL(destination, url).href
        return new Response(null, { status: 301, headers: { location } })
      }
      const file = files.get(pathname)
      return new Response(readFileSync(file ?? files.get('/404.html')), { status: file ? 200 : 404 })
    },
  }
  return { services, state }
}

test('checks current protected main just before uploading and refuses a stale queued revision', async () => {
  const publish = await publisher()
  const { services, state } = fixture()
  const queued = () => publish(run, services)
  state.main = 'c'.repeat(40) // main advanced while this run waited for the production group
  await expect(queued()).rejects.toThrow()
  expect(state.log).toEqual(['checkout', 'main'])
  state.main = sha
  for (const patch of [
    { GITHUB_ACTIONS: '' }, { GITHUB_EVENT_NAME: 'pull_request' }, { GITHUB_REPOSITORY: 'another/fork' },
    { GITHUB_REF: 'refs/heads/other' }, { GITHUB_REF_PROTECTED: 'false' }, { GITHUB_SHA: '' },
    { GH_TOKEN: '' }, { CLOUDFLARE_ACCOUNT_ID: '' }, { CLOUDFLARE_API_TOKEN: '' },
  ]) await expect(publish({ ...run, ...patch }, services)).rejects.toThrow()
  for (const checkout of [{ sha, clean: false }, { sha: 'd'.repeat(40), clean: true }]) {
    state.checkout = checkout
    await expect(queued()).rejects.toThrow()
  }
  expect(state.log).not.toContain('upload')
})

test('verifies both live names, web bytes, redirects and real missing pages after upload', async () => {
  const publish = await publisher()
  const { services, state } = fixture()
  await publish(run, services)
  expect(state.log.slice(0, 3)).toEqual(['checkout', 'main', 'upload'])
  for (const host of hosts) {
    for (const path of ['/', '/introduction/', chapter, '/reader.js', ...photos, ...redirects.keys(), missing]) {
      expect(state.log).toContain('https://' + host + path)
    }
  }
  for (const path of [chapter, ...photos, '/reader.js', '/books', missing]) {
    state.log = []
    state.broken = 'https://www.peterconridge.co.uk' + path
    await expect(publish(run, services)).rejects.toThrow()
    expect(state.log.filter((entry) => entry === 'upload')).toHaveLength(1)
    const attempts = state.log.filter((entry) => entry === state.broken).length
    expect(attempts).toBeGreaterThanOrEqual(1)
    expect(attempts).toBeLessThanOrEqual(3)
  }
  state.log = []
  state.failUpload = true
  await expect(publish(run, services)).rejects.toThrow()
  expect(state.log).toEqual(['checkout', 'main', 'upload'])
}, 30000)
