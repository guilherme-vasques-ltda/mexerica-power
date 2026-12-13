// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

import { checkedProviderResponse } from './compatible-provider-response.ts'

import type { CompatibleProtocol } from '../../../src/mexerica/compatible-provider-types.ts'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import type { ReadableStream } from 'node:stream/web'

type Connection = {
  protocol: CompatibleProtocol
  baseUrl: string
  models: readonly string[]
  key: () => Promise<string | null>
}

const LOOPBACK = '127.0.0.1'
const MAX_BODY = 32 * 1024 * 1024
const token = () => randomBytes(32).toString('base64url')

export function compatibleBaseUrl(baseUrl: string): string {
  const url = new URL(baseUrl)

  if (
    (url.protocol !== 'https:' &&
      !(url.protocol === 'http:' && [LOOPBACK, 'localhost', '[::1]'].includes(url.hostname))) ||
    url.username ||
    url.password ||
    url.href.includes('#') ||
    url.href.includes('?')
  ) {
    throw new Error('Enter an HTTPS base URL or an HTTP base URL on this computer.')
  }

  let end = url.href.length

  while (url.href[end - 1] === '/') end--

  return url.href.slice(0, end)
}

export const compatibleHeaders = (
  protocol: CompatibleProtocol,
  key: string,
): Record<string, string> =>
  protocol === 'anthropic-messages'
    ? { 'x-api-key': key, 'anthropic-version': '2023-06-01' }
    : { authorization: `Bearer ${key}` }

function leaksKey(text: string, key: string): boolean {
  const forms = [
    key,
    JSON.stringify(key).slice(1, -1),
    Array.from(key, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`).join(''),
    Buffer.from(key).toString('base64'),
    encodeURIComponent(key),
    Array.from(key, (char) => `%${char.charCodeAt(0).toString(16)}`).join(''),
  ]

  return forms.some((form) => text.includes(form))
}

/** The provider's own reason for a refusal, short and free of the key, for the log only. */
async function providerReason(upstream: Response, key: string): Promise<string> {
  try {
    const text = (await upstream.text()).slice(0, 4096)
    const parsed: unknown = JSON.parse(text)
    const error = (parsed as { error?: unknown })?.error
    const message = typeof error === 'string' ? error : (error as { message?: unknown })?.message

    if (typeof message !== 'string' || leaksKey(text, key) || leaksKey(message, key)) return ''

    return message.replace(/\s+/gu, ' ').slice(0, 200)
  } catch {
    return ''
  }
}

function fail(response: ServerResponse, status: number, close: boolean) {
  response.writeHead(status, {
    'content-type': 'application/json',
    ...(close && { connection: 'close' }),
  })
  response.end(JSON.stringify({ error: { message: 'Compatible provider request failed.' } }))
}

async function requestBody(request: IncomingMessage): Promise<Record<string, unknown> | null> {
  const chunks: Buffer[] = []
  let size = 0

  for await (const chunk of request.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
    size += chunk.length
    if (size > MAX_BODY) return null
    chunks.push(chunk)
  }

  const body: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))

  return body && typeof body === 'object' && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : null
}

export async function startCompatibleProviderBridge(
  connection: Connection,
  local?: {
    origin: string
    listen: (server: Server) => Promise<void>
    fetch: (url: string, init: RequestInit) => Promise<Response>
  },
) {
  const { protocol, key: readKey } = connection
  const models = new Set(connection.models)
  const headersForKey = (key: string) => compatibleHeaders(protocol, key)
  const upstreamFetch = local?.fetch ?? ((url: string, init: RequestInit) => fetch(url, init))
  const refuse = (response: ServerResponse, status: number) => fail(response, status, !local)
  const route = protocol === 'anthropic-messages' ? '/messages' : '/chat/completions'
  const upstreamUrl = compatibleBaseUrl(connection.baseUrl) + route
  const sessions = new Map<string, AbortController>()
  const control = token()
  let origin: string

  const localSession = () => {
    if (sessions.size >= 256) throw new Error('Too many provider sessions.')
    const session = token()

    sessions.set(session, new AbortController())

    return session
  }

  const handle = async (request: IncomingMessage, response: ServerResponse) => {
    if (request.headers.host !== new URL(origin).host || request.headers.origin) {
      return refuse(response, 403)
    }
    if (request.url === '/session' && request.headers.authorization === `Bearer ${control}`) {
      if (request.method === 'POST') {
        if (sessions.size >= 256) return refuse(response, 429)
        const session = localSession()

        response.once('close', () => {
          sessions.get(session)?.abort()
          sessions.delete(session)
        })
        response.writeHead(201, { 'content-type': 'application/json', 'cache-control': 'no-store' })

        response.write(`${JSON.stringify({ token: session })}\n`)

        return
      }
    }

    const credential =
      protocol === 'anthropic-messages'
        ? request.headers['x-api-key']
        : request.headers.authorization?.match(/^Bearer (\S+)$/u)?.[1]
    const session = typeof credential === 'string' ? sessions.get(credential) : undefined

    if (!session) return refuse(response, 401)
    if (
      request.method !== 'POST' ||
      (request.url !== route && !(route === '/messages' && request.url === '/messages?beta=true'))
    ) {
      return refuse(response, 404)
    }

    const body = await requestBody(request).catch(() => null)

    if (!body || typeof body.model !== 'string' || !models.has(body.model)) {
      return refuse(response, 400)
    }
    const key = await readKey()

    if (!key || session.signal.aborted) return refuse(response, 403)
    const abort = new AbortController()

    response.once('close', () => abort.abort())
    const upstream = await upstreamFetch(upstreamUrl, {
      method: 'POST',
      headers: { ...headersForKey(key), 'content-type': 'application/json' },
      body: JSON.stringify(body),
      redirect: 'manual',
      signal: AbortSignal.any([session.signal, abort.signal, AbortSignal.timeout(300_000)]),
    })
    const type = upstream.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()

    if (
      !upstream.ok ||
      !upstream.body ||
      (type !== 'text/event-stream' && type !== 'application/json')
    ) {
      if (!upstream.ok) {
        const reason = await providerReason(upstream, key)

        const detail = reason ? `: ${reason}` : '.'

        console.warn(`Compatible provider answered ${upstream.status}${detail}`)
      } else void upstream.body?.cancel().catch(() => {})

      return refuse(
        response,
        upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502,
      )
    }
    response.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' })
    const stream = Readable.fromWeb(upstream.body as ReadableStream<Uint8Array>)

    await pipeline(checkedProviderResponse(stream, type, key), response)
  }

  const server = createServer(
    { requestTimeout: 30_000, ...(local && { keepAliveTimeout: 0 }) },
    (request, response) => {
      void handle(request, response).catch(() => {
        if (response.headersSent) response.destroy()
        else if (!response.destroyed) refuse(response, 502)
      })
    },
  )

  if (local) {
    await local.listen(server)
    origin = local.origin
  } else
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, LOOPBACK, () => {
        const address = server.address()

        if (!address || typeof address === 'string')
          return reject(new Error('Bridge failed to bind.'))
        origin = `http://${LOOPBACK}:${address.port}`
        server.off('error', reject)
        resolve()
      })
    })
  server.unref()

  return {
    origin: origin!,
    control,
    localSession,
    close: () => {
      for (const session of sessions.values()) session.abort()
      sessions.clear()
      server.close()
      server.closeAllConnections()
    },
  }
}
