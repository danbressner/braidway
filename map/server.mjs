#!/usr/bin/env node
// Braidway's bridge: a page on this machine on one side, the braidway
// plugin on the other. It holds no model key and calls no model. The plugin
// pushes the map's state in over HTTP; what the person does on the page goes
// back to the plugin as one JSON line each on standard output.
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import http from 'node:http'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const given = process.env.BRAIDWAY_TOKEN ?? ''
const token = /^[\w-]{16,64}$/.test(given) ? given : randomBytes(18).toString('base64url')
const wanted = Number(process.env.BRAIDWAY_PORT) || 0
const MAX_BODY = 8 * 1024 * 1024
const CSP =
  "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; " +
  "connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'"

/** The newest whole state, as the text of one event: what a new page is sent. */
let last = ''
const pages = new Set()

const say = value => process.stdout.write(`${JSON.stringify(value)}\n`)
process.stdout.on('error', () => process.exit(0))

const isKey = value => {
  const a = Buffer.from(String(value ?? ''))
  const b = Buffer.from(token)

  return a.length === b.length && timingSafeEqual(a, b)
}

const bodyOf = request =>
  new Promise((resolve, reject) => {
    let size = 0
    const parts = []
    request.on('data', part => {
      size += part.length
      if (size > MAX_BODY) {
        reject(new Error('too large'))
        request.destroy()
      } else parts.push(part)
    })
    request.on('end', () => resolve(Buffer.concat(parts).toString('utf8')))
    request.on('error', reject)
  })

const answer = (response, status, text, type = 'text/plain; charset=utf-8') => {
  response.writeHead(status, {
    'content-type': type,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'content-security-policy': CSP,
    'referrer-policy': 'no-referrer',
  })
  response.end(text)
}

const server = http.createServer(async (request, response) => {
  try {
    const { port } = server.address()
    const hosts = [`127.0.0.1:${port}`, `localhost:${port}`]
    // A page of another site, or another name pointed at this machine, is refused.
    if (!hosts.includes(request.headers.host ?? '')) return answer(response, 403, 'wrong host')
    const { origin } = request.headers
    if (origin !== undefined && !hosts.some(host => origin === `http://${host}`))
      return answer(response, 403, 'wrong origin')
    const url = new URL(request.url ?? '/', `http://${request.headers.host}`)

    if (request.method === 'GET' && url.pathname === '/')
      return answer(
        response,
        200,
        await readFile(join(here, 'index.html'), 'utf8'),
        'text/html; charset=utf-8',
      )

    if (!isKey(request.headers['x-braidway'] ?? url.searchParams.get('t')))
      return answer(response, 401, 'no key')

    if (request.method === 'GET' && url.pathname === '/events') {
      response.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-store',
        connection: 'keep-alive',
      })
      response.write('retry: 1200\n\n')
      if (last !== '') response.write(`data: ${last}\n\n`)
      pages.add(response)
      say({ viewers: pages.size })
      request.on('close', () => {
        pages.delete(response)
        say({ viewers: pages.size })
      })

      return
    }

    if (request.method === 'POST' && url.pathname === '/act') {
      const act = JSON.parse(await bodyOf(request))
      if (typeof act !== 'object' || act === null) return answer(response, 400, 'not an act')
      say({ act })

      return answer(response, 200, 'ok')
    }

    if (request.method === 'POST' && url.pathname === '/push') {
      const value = JSON.parse(await bodyOf(request))
      const text = JSON.stringify(value)
      if (value?.type === 'state') last = text
      for (const page of pages) page.write(`data: ${text}\n\n`)

      return answer(response, 200, 'ok')
    }

    return answer(response, 404, 'not found')
  } catch {
    if (!response.headersSent) answer(response, 400, 'bad request')
    else response.end()
  }
})

server.on('error', error => {
  // The port of the last run is taken: any free one will do.
  if (error.code === 'EADDRINUSE' && server.listening === false) server.listen(0, '127.0.0.1')
  else process.exit(1)
})
server.on('listening', () => say({ ready: true, port: server.address().port, token }))
server.listen(wanted, '127.0.0.1')

setInterval(() => {
  for (const page of pages) page.write(': still here\n\n')
}, 20_000).unref()

// The session that started the bridge is gone: so is the bridge.
const parent = process.ppid
setInterval(() => {
  if (process.ppid !== parent) process.exit(0)
}, 3000)
for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, () => process.exit(0))
