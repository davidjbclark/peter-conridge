import { randomUUID } from 'node:crypto'
import { cpSync, lstatSync, mkdtempDisposableSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { load } from 'cheerio'
import { checkLinks } from './check-links.mjs'
import { browserChecks } from './edition-browser.mjs'
import { checkNotice, checkReadingRights } from './reading-rights.mjs'
import { siteDigest } from './rendered-edition.mjs'
import { clean, outsideCheckouts, readEvidence, render, verifyInputs } from './trusted-build.mjs'

export { siteDigest }
const project = resolve(import.meta.dirname, '..')
const write = (file, data) => writeFileSync(file, JSON.stringify(data) + '\n', { flag: 'wx', mode: 0o600 })

function requireProof(ok) {
  if (!ok) throw new Error('Missing, stale or incomplete edition verification')
}

// The browser process never supplies its own list of required cases.
function complete(target, checks) {
  const names = ['reading', 'accessibility', 'zoom', 'layout', 'photos', 'rights']
  for (const path of ['/', '/chapter/12/']) {
    for (const size of [390, 1440]) {
      for (const mode of ['on', 'off']) names.push(`cold ${path} ${size} ${mode}`)
    }
  }
  const missing = new Set(['chromium', 'firefox', 'webkit'].flatMap((browser) =>
    names.map((name) => browser + '/' + name)))
  requireProof(Array.isArray(checks) && target.run && /^[a-f0-9]{40}$/.test(target.code) &&
    /^[a-f0-9]{40}$/.test(target.content))
  for (const row of checks) {
    requireProof(row.status === 'passed' && missing.delete(row.browser + '/' + row.name) &&
      ['code', 'content', 'kind', 'run', 'digest'].every((key) => row[key] === target[key]))
    if (row.name.startsWith('cold ')) {
      requireProof(Number.isSafeInteger(row.totalBytes) && row.totalBytes > 0 && row.totalBytes <= 1_000_000 &&
        Number.isSafeInteger(row.scriptBytes) && row.scriptBytes >= 0 && row.scriptBytes <= 50_000)
    }
  }
  requireProof(!missing.size)
}

function checkVisual(target, visual) {
  requireProof(typeof visual?.reviewer === 'string' && visual.reviewer.trim() &&
    ['code', 'content', 'digest'].every((key) => visual[key] === target[key]) &&
    ['cover', 'chapters', 'pictures'].every((key) => visual[key] === true))
}

export function receipt(site, target, { visual, checks, disclosuresChecked }) {
  complete(target, checks)
  checkVisual(target, visual)
  requireProof(target.kind === 'book' && disclosuresChecked === true && siteDigest(site) === target.digest)
  return { ...target, checks, visual, disclosuresChecked }
}

// Copy only the verified static directory. Reports never enter the site.
function seal(stage, destination, target, evidence) {
  requireProof(isAbsolute(destination))
  const release = resolve(destination)
  const parent = dirname(release)
  outsideCheckouts(parent)
  const location = relative(stage, release)
  const absent = () => !lstatSync(release, { throwIfNoEntry: false })
  requireProof((isAbsolute(location) || location.startsWith('..' + sep)) && absent())
  const site = join(stage, 'site')
  const record = receipt(site, target, evidence)
  const work = mkdtempDisposableSync(join(parent, '.verified-'))
  try {
    const ready = join(work.path, 'ready')
    const copy = join(ready, 'site')
    cpSync(site, copy, { recursive: true, errorOnExist: true, force: false })
    requireProof(siteDigest(copy) === target.digest && siteDigest(site) === target.digest)
    write(join(ready, 'receipt.json'), record)
    outsideCheckouts(parent)
    requireProof(absent())
    renameSync(ready, release)
  } finally {
    work.remove()
  }
}

async function verify(request) {
  const stage = request.output
  outsideCheckouts(stage)
  const site = join(stage, 'site')
  const record = readEvidence(join(stage, 'stage.json'))
  const inputs = verifyInputs(request, record.kind)
  requireProof(isDeepStrictEqual(record, inputs.record))
  const target = { ...record, run: randomUUID(), digest: siteDigest(site) }
  // Never execute staged code. Rebuild separately with the checked source
  // and templates, then bind every filename and byte before opening a browser.
  const work = mkdtempDisposableSync(join(dirname(stage), '.compare-'))
  try {
    const reference = await render(work.path, inputs)
    checkLinks(site, undefined, { ...inputs.book, reference })
    requireProof(siteDigest(reference) === target.digest)
  } finally {
    work.remove()
  }
  const disclosuresChecked = request.privateDetails !== undefined
  if (disclosuresChecked) checkReadingRights(site, readEvidence(request.privateDetails))
  else {
    const pages = ['', ...inputs.book.sections.map(({ id }) => id.replace('chapter-', 'chapter/'))]
    for (const path of pages) checkNotice(load(readFileSync(join(site, path, 'index.html'), 'utf8')))
  }
  const checks = await browserChecks(site, target)
  complete(target, checks)
  clean(project, target.code)
  clean(inputs.checkout, target.content)
  requireProof(siteDigest(site) === target.digest && isDeepStrictEqual(readEvidence(join(stage, 'stage.json')), record))

  const pending = []
  if (target.kind !== 'book') pending.push('source review')
  if (!disclosuresChecked) pending.push('private details')
  let visual
  if (request.visual === undefined) pending.push('visual inspection')
  else {
    visual = readEvidence(request.visual)
    checkVisual(target, visual)
  }
  const evidence = { checks, visual, disclosuresChecked }
  write(join(stage, 'verification-' + target.run + '.json'), { ...target, ...evidence, pending })
  if (request.release !== undefined) {
    requireProof(!pending.length)
    seal(stage, request.release, target, evidence)
    console.log('Verified directory and private receipt created. Publication requires separate approval.')
  } else {
    console.log(`Checked ${checks.length} browser cases. No release created.`)
    if (pending.length) console.log('Pending checks include ' + pending.join(', ') + '.')
  }
}

if (import.meta.main) {
  try {
    requireProof(process.argv.length === 3)
    await verify(readEvidence(process.argv[2]))
  } catch {
    console.error('Edition verification stopped. Hold publication and review the private evidence.')
    process.exitCode = 1
  }
}
