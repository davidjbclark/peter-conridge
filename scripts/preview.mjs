import { createReadStream, readFileSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join } from 'node:path'
import { parseArgs } from 'node:util'
import { gzipSync } from 'node:zlib'
import { readRoutes } from './routes.mjs'
import { verifySite } from './static-edition.mjs'

const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
}

export function createPreview(root, privateStage = true) {
  const { files, redirects } = readRoutes(root)
  return createServer(async (request, response) => {
    if (privateStage) response.setHeader('Cache-Control', 'private, no-store')
    const path = request.url.split('?')[0]
    if (redirects.has(path)) {
      response.writeHead(301, { Location: redirects.get(path) }).end()
      return
    }

    const found = files.has(path) && path !== '/404.html'
    const file = files.get(found ? path : '/404.html')
    const headers = { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' }
    try {
      if (/\.m?js$/i.test(file)) {
        headers.Vary = 'Accept-Encoding'
        if (/(^|,)\s*gzip\s*(,|$)/i.test(request.headers['accept-encoding'] ?? '')) {
          const encoded = gzipSync(await readFile(file))
          response.writeHead(200, { ...headers, 'Content-Encoding': 'gzip', 'Content-Length': encoded.length })
          response.end(request.method === 'HEAD' ? undefined : encoded)
          return
        }
      }
      response.writeHead(found ? 200 : 404, { ...headers, 'Content-Length': (await stat(file)).size })
      if (request.method === 'HEAD') response.end()
      else createReadStream(file).on('error', () => response.destroy()).pipe(response)
    } catch {
      response.writeHead(500).end()
    }
  })
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      host: { type: 'string', default: '127.0.0.1' },
      port: { type: 'string', default: '4321' },
      sample: { type: 'boolean' },
      private: { type: 'string' },
    },
  })
  function preview() {
    if (values.private === undefined) {
      if (values.sample) return createPreview('build/preview', false)
      verifySite()
      return createPreview('site', false)
    }
    try {
      if (values.sample || values.host !== '127.0.0.1') throw new Error()
      const stage = JSON.parse(readFileSync(join(values.private, 'stage.json'), 'utf8'))
      if (!['book', 'proof'].includes(stage.kind)) throw new Error()
      return createPreview(join(values.private, 'site'))
    } catch {
      throw new Error('Private preview requires a complete local stage and loopback address')
    }
  }

  const server = preview()
  server.listen(Number(values.port), values.host, () => {
    const label = values.private !== undefined ? 'Private preview' : values.sample ? 'Sample preview' : 'Book preview'
    console.log(`${label} at http://${values.host}:${server.address().port}/`)
  })
}
