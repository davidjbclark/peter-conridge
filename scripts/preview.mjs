import { createReadStream } from 'node:fs'
import { createServer } from 'node:http'
import { extname } from 'node:path'
import { parseArgs } from 'node:util'
import { readRoutes } from './routes.mjs'

const { values } = parseArgs({
  options: {
    host: { type: 'string', default: '127.0.0.1' },
    port: { type: 'string', default: '4321' },
  },
})
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
}
const { files, redirects } = readRoutes('build/preview')
const server = createServer((request, response) => {
  const path = request.url.split('?')[0]
  if (redirects.has(path)) {
    response.writeHead(301, { Location: redirects.get(path) }).end()
    return
  }

  const found = files.has(path) && path !== '/404.html'
  const file = files.get(found ? path : '/404.html')
  response.writeHead(found ? 200 : 404, {
    'Content-Type': types[extname(file)] ?? 'application/octet-stream',
  })
  if (request.method === 'HEAD') response.end()
  else createReadStream(file).on('error', () => response.destroy()).pipe(response)
})
server.listen(Number(values.port), values.host, () => {
  console.log(`Sample preview at http://${values.host}:${server.address().port}/`)
})
