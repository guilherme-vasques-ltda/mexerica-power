// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { randomBytes, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

import { isRetiredAnthropicChat } from './compatible-model-retirement.ts'
import { checkedProviderResponse } from './compatible-provider-response.ts'
import { rejectedResponsesImage } from './engine/responses-image-rejection.ts'
import {
  containsResponsesMedia,
  statelessResponses,
  statelessResponsesCount,
} from './engine/responses-request.ts'

import type { CompatibleProtocol } from '../../../src/mexerica/compatible-provider-types.ts'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { ReadableStream } from 'node:stream/web'

export type ProviderProtocol = CompatibleProtocol | 'openai-responses'

type Connection = {
  protocol: ProviderProtocol
  operation?: 'chat' | 'tools'
  baseUrl: string
  models: readonly string[]
  key: () => Promise<string | null>
  responsesInput?: (body: Record<string, unknown>) => void
}

const LOOPBACK = '127.0.0.1'
const MAX_BODY = 32 * 1024 * 1024
const token = () => randomBytes(32).toString('base64url')
const OPENAI_API = 'https://api.openai.com/v1'
const ANTHROPIC_API = 'https://api.anthropic.com/v1'
const RESPONSES_COUNT = '/responses/input_tokens'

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
  protocol: ProviderProtocol,
  key: string,
): Record<string, string> =>
  protocol === 'anthropic-messages'
    ? { 'x-api-key': key, 'anthropic-version': '2023-06-01' }
    : { authorization: `Bearer ${key}` }

export const isOfficialOpenAi = (baseUrl: string) => compatibleBaseUrl(baseUrl) === OPENAI_API

export function providerRoute(protocol: ProviderProtocol) {
  if (protocol === 'openai-responses') return '/responses'
  if (protocol === 'anthropic-messages') return '/messages'

  return '/chat/completions'
}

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

function fail(response: ServerResponse, status: number, code?: 'model_retired' | 'image_rejected') {
  response.writeHead(status, {
    'content-type': 'application/json',
    connection: 'close',
    ...(code === 'image_rejected' && { 'x-mexerica-image-rejected': '1' }),
  })
  response.end(JSON.stringify({ error: { message: 'Compatible provider request failed.', code } }))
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

export async function startCompatibleProviderBridge(connection: Connection) {
  const { protocol, key: readKey } = connection
  const models = new Set(connection.models)
  const headersForKey = (key: string) => compatibleHeaders(protocol, key)
  const responses = protocol === 'openai-responses'

  if (responses && !isOfficialOpenAi(connection.baseUrl))
    throw new Error('Invalid provider destination.')
  const route = providerRoute(protocol)
  const upstreamBase = compatibleBaseUrl(connection.baseUrl)
  const directAnthropicChat =
    protocol === 'anthropic-messages' &&
    upstreamBase === ANTHROPIC_API &&
    connection.operation !== 'tools'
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
      return fail(response, 403)
    }
    if (request.url === '/session' && request.headers.authorization === `Bearer ${control}`) {
      if (request.method === 'POST') {
        if (sessions.size >= 256) return fail(response, 429)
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
    const count = responses && request.url === RESPONSES_COUNT

    if (!session) return fail(response, 401)
    if (
      request.method !== 'POST' ||
      (!count &&
        request.url !== route &&
        !(route === '/messages' && request.url === '/messages?beta=true'))
    ) {
      return fail(response, 404)
    }

    const body = await requestBody(request).catch(() => null)

    if (
      !body ||
      typeof body.model !== 'string' ||
      !models.has(body.model) ||
      (responses &&
        (containsResponsesMedia(body.input) ||
          !(count ? statelessResponsesCount(body) : statelessResponses(body))))
    ) {
      return fail(response, 400)
    }
    const key = await readKey()

    if (!key || (responses && !key.startsWith('sk-')) || session.signal.aborted)
      return fail(response, 403)
    if (directAnthropicChat && isRetiredAnthropicChat(body.model, new Date().toISOString()))
      return fail(response, 410, 'model_retired')
    if (responses && !count) connection.responsesInput?.(body)
    const abort = new AbortController()
    const payload = JSON.stringify(body)

    response.once('close', () => abort.abort())
    const modelCall = responses && !count ? randomUUID() : undefined
    const dispatchedAt = modelCall ? Date.now() : undefined
    const upstream = await fetch(upstreamBase + (count ? RESPONSES_COUNT : route), {
      method: 'POST',
      headers: { ...headersForKey(key), 'content-type': 'application/json' },
      body: payload,
      redirect: 'manual',
      signal: AbortSignal.any([session.signal, abort.signal, AbortSignal.timeout(300_000)]),
    })
    const type = upstream.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()

    if (
      !upstream.ok ||
      !upstream.body ||
      (type !== 'application/json' && (count || type !== 'text/event-stream'))
    ) {
      if (!upstream.ok && !responses) {
        const reason = await providerReason(upstream, key)

        const detail = reason ? `: ${reason}` : '.'

        console.warn(`Compatible provider answered ${upstream.status}${detail}`)
      } else {
        if (
          responses &&
          !count &&
          !connection.responsesInput &&
          (await rejectedResponsesImage(upstream, type))
        )
          return fail(response, upstream.status, 'image_rejected')
        void upstream.body?.cancel().catch(() => {})
      }

      return fail(response, upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502)
    }
    response.writeHead(200, {
      'content-type': type,
      'cache-control': 'no-store',
      ...(modelCall && {
        'x-model-call-id': modelCall,
        'x-model-call-dispatched-at': String(dispatchedAt),
      }),
    })
    const stream = Readable.fromWeb(upstream.body as ReadableStream<Uint8Array>)

    await pipeline(checkedProviderResponse(stream, type, key), response)
  }

  const server = createServer({ requestTimeout: 30_000 }, (request, response) => {
    void handle(request, response).catch(() => {
      if (response.headersSent) response.destroy()
      else if (!response.destroyed) fail(response, 502)
    })
  })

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
