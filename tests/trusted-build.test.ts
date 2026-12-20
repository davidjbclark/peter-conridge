import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  cpSync, existsSync, mkdirSync, mkdtempDisposableSync, readFileSync, readdirSync, symlinkSync,
  unlinkSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { load } from 'cheerio'
import sharp from 'sharp'
import { expect, test } from 'vitest'

function git(cwd: string, ...args: string[]) {
  return execFileSync('git', ['-c', 'user.name=Example Reader', '-c', 'user.email=reader@example.invalid',
    '-c', 'commit.gpgSign=false', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8', stdio: 'pipe' }).trim()
}

function commit(root: string) {
  git(root, 'add', '-A')
  git(root, 'commit', '-qm', 'Synthetic edition')
  return git(root, 'rev-parse', 'HEAD')
}

function put(root: string, path: string, data: Buffer | string) {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), data)
  return { path, sha256: createHash('sha256').update(data).digest('hex') }
}

async function checkCandidate(name: string) {
  const script = '../scripts/check-links.mjs'
  const { checkLinks } = await import(/* @vite-ignore */ script)
  const stage = mkdtempDisposableSync(join(tmpdir(), 'book-stage-'))
  try {
    cpSync('build/preview', stage.path, { recursive: true })
    expect(() => checkLinks(stage.path)).not.toThrow()
    unlinkSync(join(stage.path, 'plates', name))
    expect(() => checkLinks(stage.path), name).toThrow(/picture|candidate/i)
  } finally {
    stage.remove()
  }
}

async function checkoutFixture(parent: string) {
  const source = join(parent, 'code')
  const checkout = join(parent, 'content')
  const output = join(parent, 'output')
  for (const path of [source, checkout]) {
    mkdirSync(path)
    git(path, 'init', '-qb', 'main')
  }
  for (const path of ['src', 'public', 'scripts', 'package.json', 'package-lock.json',
    'astro.config.mjs', 'tsconfig.json', '.gitignore']) {
    cpSync(path, join(source, path), { recursive: true })
  }
  symlinkSync(resolve('node_modules'), join(source, 'node_modules'), 'junction')
  // Only this disposable code checkout substitutes a tiny source comparison
  // for the 500-page T11 evidence. The CLI, staging and Astro build are real.
  put(source, 'scripts/image-placements.mjs', `
    import { readFileSync } from 'node:fs'
    import { join } from 'node:path'
    export function verifyPictures(root, inventory, observations, reviewed) {
      if (!inventory[0].synthetic || typeof reviewed !== 'boolean' ||
          reviewed && !observations.reviewed) throw new Error('Synthetic review incomplete')
      return JSON.parse(readFileSync(join(root, 'converted/book.json'), 'utf8'))
    }
  `)
  const code = commit(source)
  const sections = ['Introduction', ...Array.from({ length: 18 }, (_, i) => 'Chapter ' + (i + 1)),
    'References', 'Illustrations'].map((title, i) => ({
    id: title.toLowerCase().replace(' ', '-'), title,
    blocks: [
      ...(i === 1 ? [{ type: 'figure', id: 'opening', image: 'hill' }] : []),
      { type: 'heading', id: 'title-' + i, text: i === 1 ? 'Chapter One.' : title },
      ...(i === 0 ? [{ type: 'heading', id: 'second', text: 'About this walk' }] : []),
      ...(i === 0 ? [{ type: 'figure', id: 'intro-avatar', image: 'home-avatar' }] : []),
      { type: 'paragraph', id: 'walk-' + i, runs: ['An invented gate at ', { em: 'sunset.' }] },
      ...(i === 0 ? ['humble', 'history', 'insta', 'cover'].map((name) =>
        ({ type: 'figure', id: 'intro-' + name, image: 'home-' + name })) : []),
      ...(i === 12 ? [{ type: 'figure', id: 'detail', image: 'hill', credit: 'An invented artist.' }] : []),
    ],
  }))
  const book = {
    frontispiece: 'home-upstream', sections,
    images: [
      { id: 'home-cover', width: 626, height: 626, alt: 'Pebbles.' },
      { id: 'home-avatar', width: 690, height: 690, alt: 'A swimmer.' },
      ...['home-upstream', 'home-humble', 'home-history', 'home-insta', 'hill']
        .map((id) => ({ id, width: 600, height: 400, alt: 'An invented hillside.' })),
    ],
  }
  const files = [
    put(checkout, 'converted/book.json', JSON.stringify(book)),
    ...await Promise.all(book.images.map(async ({ id, width, height }) =>
      put(checkout, 'image-masters/' + id + '.png', await sharp({
        create: { width, height, channels: 4, background: '#567846aa' },
      }).png().toBuffer()))),
    put(checkout, 'reconciliation.json', '{}'),
  ]
  const content = commit(checkout)
  const inventory = join(parent, 'inventory.json')
  const observations = join(parent, 'observations.json')
  writeFileSync(inventory, '[{"synthetic":true}]')
  writeFileSync(observations, '{"reviewed":false}')
  const request = {
    checkout, code, content, files, inventory, observations, output,
    edition: 'The Meeting of the Waters', author: 'Peter Conridge',
    review: { code, content, reviewer: 'Synthetic reader' },
  }
  function run(mode: 'proof' | 'book', changes: object = {}, missing = false) {
    const input = join(parent, 'input.json')
    writeFileSync(input, JSON.stringify({ ...request, ...changes }))
    const result = spawnSync(process.execPath, ['--run', 'build:' + mode, '--', ...missing ? [] : [input]], {
      cwd: source, encoding: 'utf8', timeout: 30_000, env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
    })
    if (result.error) throw result.error
    expect(result.stdout + result.stderr).not.toContain(parent)
    expect(result.stdout + result.stderr).not.toMatch(/An invented|Synthetic reader/)
    return result.status
  }
  return { source, checkout, output, request, run, book }
}

test('rejects missing responsive cover candidates and requires pinned clean independent inputs', async () => {
  await checkCandidate('river-360.webp')
  const dir = mkdtempDisposableSync(join(tmpdir(), 'book-inputs-'))
  try {
    const { source, checkout, output, request, run } = await checkoutFixture(dir.path)
    writeFileSync(request.observations, '{"reviewed":true}')
    expect(run('book', {}, true)).toBe(1)
    for (const bad of [
      { checkout: undefined }, { checkout: source }, { code: 'a'.repeat(40) }, { content: 'b'.repeat(40) },
      { edition: 'Sample edition' }, { author: 'Unknown' }, { review: undefined },
      { review: { ...request.review, code: 'c'.repeat(40) } },
      { files: request.files.slice(1) }, { files: request.files.map((file) => ({ ...file, sha256: '0'.repeat(64) })) },
      { output: join(source, 'build', 'book') }, { output: join(checkout, 'site') },
    ]) expect(run('book', bad)).toBe(1)
    expect(existsSync(output)).toBe(false)
    put(source, 'src/dirty.ts', 'export {}')
    expect(run('proof')).toBe(1)
    unlinkSync(join(source, 'src/dirty.ts'))
    put(checkout, 'converted/extra.json', '{}')
    expect(run('proof')).toBe(1)
    unlinkSync(join(checkout, 'converted/extra.json'))
    symlinkSync(source, join(dir.path, 'alias'), 'junction')
    expect(run('proof', { output: join(dir.path, 'alias', 'build', 'linked') })).toBe(1)
    symlinkSync(source, join(checkout, 'converted/escape'), 'junction')
    expect(run('proof')).toBe(1)
    expect(existsSync(output)).toBe(false)
  } finally {
    dir.remove()
  }
}, 60_000)

test('refuses missing detail variants, sample substitution, unsafe assets and executable manuscript data', async () => {
  await checkCandidate('landing-small.webp')
  const dir = mkdtempDisposableSync(join(tmpdir(), 'book-invalid-'))
  try {
    const { checkout, output, request, book, run } = await checkoutFixture(dir.path)
    const malicious = structuredClone(book)
    malicious.sections[1].blocks[1].text = '<script>alert(1)</script>'
    for (const unsafe of [
      readFileSync('src/sample.json', 'utf8'), JSON.stringify(malicious),
      JSON.stringify({ ...book, images: [{ ...book.images[0], src: 'https://example.invalid/image.jpg' }] }),
      JSON.stringify(book).replaceAll('"hill"', '"../outside"'),
    ]) {
      const file = put(checkout, 'converted/book.json', unsafe)
      const content = commit(checkout)
      expect(run('proof', { content, files: [file, ...request.files.slice(1)] })).toBe(1)
      expect(existsSync(output)).toBe(false)
    }
  } finally {
    dir.remove()
  }
}, 60_000)

test('stages a fresh private proof and a separate reviewed edition after an interrupted render', async () => {
  await checkCandidate('landing-720.webp')
  const dir = mkdtempDisposableSync(join(tmpdir(), 'book-render-'))
  try {
    const { source, output, request, run } = await checkoutFixture(dir.path)
    expect(run('book')).toBe(1)
    expect(existsSync(output)).toBe(false)
    const template = 'src/pages/contents.astro'
    const intact = readFileSync(join(source, template))
    put(source, template, '---\nprocess.exit(19)\n---\n')
    expect(run('proof', { code: commit(source) })).toBe(1)
    expect(existsSync(output)).toBe(false)
    put(source, template, intact)
    const code = commit(source)
    expect(run('proof', { code, review: undefined })).toBe(0)
    const site = join(output, 'site')
    const html = (path: string) => readFileSync(join(site, path, 'index.html'), 'utf8')
    expect(html('')).toContain('Private proof')
    expect(html('')).not.toMatch(/sample edition|invented text and pictures/i)
    expect(existsSync(join(site, 'sample'))).toBe(false)
    const cover = load(html(''))
    expect(cover('img')).toHaveLength(1)
    expect(cover('img').attr('alt')).toBe('Pebbles.')
    expect(cover('picture source').attr('srcset')).toContain('/plates/home-cover-626.webp 626w')
    expect(html('')).not.toContain('home-upstream')
    expect(readdirSync(join(site, 'plates')).every((name) => /^(hill|home-cover|home-avatar)-/.test(name))).toBe(true)
    const first = load(html('chapter/1'))
    expect(first('article > figure + h1').text()).toBe('Chapter One.')
    expect(first('h1')).toHaveLength(1)
    const intro = load(html('introduction'))
    expect(intro('img')).toHaveLength(1)
    expect(intro('img').attr('alt')).toBe('A swimmer.')
    expect(intro('picture source').attr('srcset')).toContain('/plates/home-avatar-690.webp 690w')
    expect(intro('article > h2 + figure + p').text()).toBe('An invented gate at sunset.')
    expect(intro('article > h1').text()).toBe('Introduction')
    expect(intro('article > h2').text()).toBe('About this walk')
    const chapter = load(html('chapter/12'))
    expect(chapter('#detail img').attr('src')).toMatch(/\.jpg$/)
    expect(chapter('#detail figcaption').text().trim()).toBe('An invented artist.')
    const large = chapter('#detail a')
    expect(large.text()).toContain('View larger picture')
    const picture = await sharp(join(site, large.attr('href')!)).metadata()
    expect(picture).toMatchObject({ width: 600, height: 400, format: 'jpeg' })
    expect(JSON.parse(readFileSync(join(output, 'stage.json'), 'utf8'))).toMatchObject({
      kind: 'proof', code, content: request.content,
    })
    expect(run('proof', { code })).toBe(1)
    expect(html('')).toContain('Private proof')
    writeFileSync(request.observations, '{"reviewed":true}')
    const other = join(dir.path, 'reviewed')
    expect(run('book', { output: other, code, review: { ...request.review, code } })).toBe(0)
    expect(readFileSync(join(other, 'site/index.html'), 'utf8')).not.toMatch(/Private proof|Sample edition/i)
    const { siteDigest } = await import('../scripts/rendered-edition.mjs')
    expect(siteDigest(join(other, 'site'))).toMatch(/^[a-f0-9]{64}$/)
    expect(JSON.parse(readFileSync(join(other, 'stage.json'), 'utf8'))).toMatchObject({
      kind: 'book', code, content: request.content,
    })
    expect(existsSync(join(other, 'release'))).toBe(false)
  } finally {
    dir.remove()
  }
}, 90_000)
