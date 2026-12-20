import { execFileSync } from 'node:child_process'
import { lstatSync, readFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'
import { repository } from './outgoing-history.mjs'
import { readRoutes } from './routes.mjs'
import { verifySite } from './static-edition.mjs'

const hosts = ['peterconridge.co.uk', 'www.peterconridge.co.uk']
const config = 'wrangler.json'
const wrangler = 'deploy/node_modules/wrangler/bin/wrangler.js'
class ReleaseError extends Error {}

function checkout() {
  const git = (...args) => execFileSync('git', args, {
    env: { PATH: process.env.PATH, GIT_OPTIONAL_LOCKS: '0' },
    encoding: 'utf8', stdio: 'pipe', timeout: 30000,
  }).trim()
  return {
    sha: git('rev-parse', 'HEAD'),
    clean: !git('status', '--porcelain', '--untracked-files=all', '--ignore-submodules=none'),
  }
}

function checkCandidate(env, services) {
  if (env.GITHUB_ACTIONS !== 'true' || env.GITHUB_EVENT_NAME !== 'push' ||
      env.GITHUB_REPOSITORY !== repository || env.GITHUB_REF !== 'refs/heads/main' ||
      env.GITHUB_REF_PROTECTED !== 'true' || !/^[0-9a-f]{40}$/.test(env.GITHUB_SHA) ||
      !env.GH_TOKEN?.trim() || !env.CLOUDFLARE_API_TOKEN?.trim() ||
      !/^[0-9a-f]{32}$/.test(env.CLOUDFLARE_ACCOUNT_ID)) {
    throw new ReleaseError('Expected a protected main push with production credentials.')
  }
  const current = services.checkout()
  if (current.sha !== env.GITHUB_SHA || !current.clean) throw new ReleaseError('Unexpected checkout.')
  // No Worker script, routing changes, build command or alternate upload directory.
  if (!lstatSync(config).isFile() || !isDeepStrictEqual(JSON.parse(readFileSync(config, 'utf8')), {
    name: 'peter-conridge-reader', compatibility_date: '2026-01-01', workers_dev: true, preview_urls: false,
    assets: { directory: './site', html_handling: 'auto-trailing-slash', not_found_handling: '404-page' },
  })) throw new ReleaseError('Unexpected Worker configuration.')
  verifySite()
}

// This request runs inside the production concurrency group, after any queueing.
async function checkMain(env, services) {
  const response = await services.fetch('https://api.github.com/repos/' + repository + '/git/ref/heads/main', {
    headers: { authorization: 'Bearer ' + env.GH_TOKEN },
    redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(10000),
  })
  if (response.status !== 200) throw new ReleaseError('Could not confirm the current main revision.')
  const { ref, object } = await response.json()
  if (ref !== env.GITHUB_REF || object?.type !== 'commit' || object.sha !== env.GITHUB_SHA) {
    throw new ReleaseError('This revision is no longer the tip of main.')
  }
}

async function matches(url, { files, redirects }, services) {
  const response = await services.fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10000) })
  if (redirects.has(url.pathname)) {
    await response.body?.cancel()
    const location = response.headers.get('location')
    return response.status === 301 && location &&
      new URL(location, url).href === new URL(redirects.get(url.pathname), url).href
  }
  const file = files.get(url.pathname)
  const expected = readFileSync(file ?? files.get('/404.html'))
  const body = Buffer.from(await response.arrayBuffer())
  return response.status === (file ? 200 : 404) && body.equals(expected)
}

async function checkLive(services) {
  const routes = readRoutes('site')
  const paths = ['/', '/introduction/', '/chapter/12/', '/reader.js',
    '/plates/home-cover-626.webp', '/plates/home-avatar-690.webp', ...routes.redirects.keys(), '/chapter/19/']
  const urls = hosts.flatMap((host) => paths.map((path) => new URL(path, 'https://' + host)))
  // Retry only public reads while the new version propagates. Wait for every
  // probe to finish before releasing the production concurrency group.
  const results = await Promise.allSettled(urls.map(async (url) => {
    for (const delay of [0, 2000, 5000]) {
      if (delay) await services.wait(delay)
      if (await matches(url, routes, services).catch(() => false)) return
    }
    throw new ReleaseError('Live verification failed for ' + url.href)
  }))
  const failure = results.find((result) => result.status === 'rejected')
  if (failure) throw failure.reason
}

export async function publish(env, services) {
  checkCandidate(env, services)
  await checkMain(env, services)
  try {
    // Pass only the Worker credential to Wrangler. Never echo its raw output.
    services.execute(process.execPath, [wrangler, 'deploy', '--config', config], {
      env: {
        PATH: env.PATH, HOME: env.HOME, CI: 'true', WRANGLER_SEND_METRICS: 'false',
        CLOUDFLARE_ACCOUNT_ID: env.CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN: env.CLOUDFLARE_API_TOKEN,
      },
      stdio: 'pipe', timeout: 300000,
    })
  } catch {
    throw new ReleaseError('Wrangler failed. Check the active version in Cloudflare before retrying.')
  }
  await checkLive(services)
}

if (import.meta.main) {
  try {
    await publish(process.env, { checkout, execute: execFileSync, fetch, wait })
    console.log('Published the verified book and checked both live domains.')
  } catch (error) {
    console.error(error instanceof ReleaseError ? error.message : 'Release stopped. Check the revision and edition.')
    process.exitCode = 1
  }
}
