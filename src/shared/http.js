import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import { AppError, codes, requireValue } from './errors.js'
import { sameSecret } from './security.js'

const bodyLimit = 32 * 1024
export const json = (data, status = 200) => Response.json(data, {
  status,
  headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
})

export async function readJson(request) {
  requireValue(/^application\/json(?:;|$)/i.test(request.headers.get('content-type') ?? ''),
    'BAD_INPUT', 'Ожидается JSON')
  const chunks = []
  let length = 0
  for await (const chunk of request.body ?? []) {
    length += chunk.length
    requireValue(length <= bodyLimit, 'BAD_INPUT', 'Слишком большой запрос')
    chunks.push(chunk)
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    requireValue(data && typeof data === 'object' && !Array.isArray(data), 'BAD_INPUT', 'Ожидается объект')
    return data
  } catch (error) {
    if (error instanceof AppError) throw error
    throw new AppError('BAD_INPUT', 'Некорректный JSON')
  }
}

export function onError(error) {
  if (error instanceof AppError) {
    return json({ error: { code: error.code, message: error.message } }, codes[error.code] ?? 400)
  }
  console.error(error)
  return json({ error: { code: 'UNAVAILABLE', message: 'Сервис временно недоступен' } }, 503)
}

export function internalHandler(secret, commands, ready) {
  return async (request) => {
    try {
      const path = new URL(request.url).pathname
      if (request.method === 'GET' && path === '/health') {
        await ready()
        return json({ ok: true })
      }
      requireValue(sameSecret(request.headers.get('x-internal-key'), secret), 'FORBIDDEN', 'Доступ запрещён')
      const command = Object.hasOwn(commands, path) && commands[path]
      requireValue(request.method === 'POST' && command, 'NOT_FOUND', 'Операция не найдена')
      return json(await command(await readJson(request)))
    } catch (error) {
      return onError(error)
    }
  }
}

export function listen(handler, port, host) {
  const server = createServer({ requestTimeout: 8_000, headersTimeout: 4_000 }, async (incoming, outgoing) => {
    try {
      const sendsBody = !['GET', 'HEAD'].includes(incoming.method)
      const request = new Request('http://localhost' + incoming.url, {
        method: incoming.method,
        headers: incoming.headers,
        ...(sendsBody && { body: Readable.toWeb(incoming), duplex: 'half' }),
      })
      const response = await handler(request)
      outgoing.writeHead(response.status, Object.fromEntries(response.headers))
      outgoing.end(Buffer.from(await response.arrayBuffer()))
    } catch (error) {
      if (!outgoing.headersSent) outgoing.writeHead(500)
      outgoing.end()
      console.error(error)
    }
  })
  server.listen(port, host, () => console.log('HTTP ' + host + ':' + port))
  return server
}

export function makeTransport(fetcher, urls, secret) {
  return async (service, path, payload) => {
    try {
      const options = { signal: AbortSignal.timeout(3000) }
      if (payload !== undefined) {
        options.method = 'POST'
        options.headers = { 'Content-Type': 'application/json', 'x-internal-key': secret }
        options.body = JSON.stringify(payload)
      }
      const result = await fetcher(new URL(path, urls[service]), options)
      const data = await result.json()
      if (!result.ok) throw new AppError(data.error?.code ?? 'UNAVAILABLE',
        data.error?.message ?? 'Сервис временно недоступен')
      return data
    } catch (error) {
      if (error instanceof AppError) throw error
      throw new AppError('UNAVAILABLE', 'Сервис ' + service + ' временно недоступен')
    }
  }
}

export function localFetch(handlers) {
  return (url, options) => handlers[url.hostname](new Request(url, options))
}
