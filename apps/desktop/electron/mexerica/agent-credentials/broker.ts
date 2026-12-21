import { leaks, maskForms } from './mask.ts'
import { serveAgent } from './socket.ts'
import { entryFor, fetchTransport, resolvePublic } from './transport.ts'

import type { CredentialMeta } from '../../../shared/mexerica/agent-credentials.ts'
import type { CredentialStore } from './store.ts'
import type { AuditEntry, Pin, Resolver, Transport } from './transport.ts'

const MAX_BODY = 256_000
const MAX_QUERY_PATH = 2000
const GRANT_LIFETIME_MS = 12 * 60 * 60 * 1000

const REQUEST_HEADERS = new Set([
  'accept',
  'accept-language',
  'content-type',
  'if-match',
  'if-none-match',
  'idempotency-key',
])
const EXTRA_HEADER = /^(x-[a-z0-9-]+|[a-z0-9-]+-version)$/iu
const SENSITIVE_HEADER = /auth|cookie|token|key|secret|forwarded|host|credential/iu
const RESPONSE_HEADERS = new Set([
  'content-type',
  'content-length',
  'date',
  'etag',
  'last-modified',
  'location',
  'retry-after',
  'link',
  'cache-control',
  'x-request-id',
  'x-ratelimit-limit',
  'x-ratelimit-remaining',
  'x-ratelimit-reset',
])

export class Refused extends Error {
  readonly status: number | undefined

  constructor(message: string, status?: number) {
    super(message)
    this.status = status
  }
}

export type Grant = { agent: string; conversation?: string }
type Served = Grant & { scope: string | null }
export type BrokerOptions = {
  store: CredentialStore
  audit: (entry: AuditEntry) => void
  transport?: Transport
  /** For tests: where a request for a fixed origin is actually sent. */
  resolveTarget?: (origin: string) => string
  /** For tests: how a host name is resolved before the connection is pinned to the answer. */
  resolveAddresses?: Resolver
  now?: () => number
  lifetimeMs?: number
}

const within = (prefix: string, pathname: string) =>
  prefix === '/' || pathname === prefix || pathname.startsWith(`${prefix}/`)

export function createCredentialBroker(options: BrokerOptions) {
  const { store, audit } = options
  const transport = options.transport ?? fetchTransport
  const now = options.now ?? Date.now
  const open = new Set<{ close: () => void }>()

  const safeList = async () => {
    const bound = await Promise.all(store.list().map((item) => store.readBound(item.name)))

    return bound.flatMap((item) =>
      item?.meta.active
        ? [
            {
              name: item.meta.name,
              origin: item.meta.origin,
              methods: item.meta.methods,
              pathPrefix: item.meta.pathPrefix,
              delivery:
                item.meta.delivery.kind === 'bearer'
                  ? 'Authorization: Bearer'
                  : item.meta.delivery.name,
            },
          ]
        : [],
    )
  }

  function target(meta: CredentialMeta, method: string, rawPath: string) {
    if (!meta.methods.includes(method as never)) throw new Refused('method')
    if (
      !rawPath.startsWith('/') ||
      rawPath.startsWith('//') ||
      rawPath.length > MAX_QUERY_PATH ||
      /[\\\s]|%2e|%2f|%5c|\.\./iu.test(rawPath.split('?')[0] ?? '')
    )
      throw new Refused('path')
    const url = new URL(rawPath, meta.origin)

    if (url.origin !== meta.origin || url.hash || !within(meta.pathPrefix, url.pathname))
      throw new Refused('path')

    return url
  }

  function headersFor(meta: CredentialMeta, value: string, asked: unknown) {
    const out: Record<string, string> = { 'accept-encoding': 'identity' }

    for (const [name, text] of Object.entries((asked ?? {}) as Record<string, unknown>)) {
      const key = name.toLowerCase()
      const delivered = meta.delivery.kind === 'header' ? meta.delivery.name.toLowerCase() : ''

      if (typeof text !== 'string' || /[\r\n]/u.test(text) || text.length > 500)
        throw new Refused('header')
      if (
        key === delivered ||
        !(REQUEST_HEADERS.has(key) || (EXTRA_HEADER.test(key) && !SENSITIVE_HEADER.test(key)))
      )
        throw new Refused('header')
      out[key] = text
    }
    if (meta.delivery.kind === 'bearer') out.authorization = `Bearer ${value}`
    else out[meta.delivery.name.toLowerCase()] = value

    return out
  }

  async function call(grant: Served, request: Record<string, unknown>) {
    const name = typeof request.name === 'string' ? request.name : ''
    const method = typeof request.method === 'string' ? request.method.toUpperCase() : ''
    const rawPath = typeof request.path === 'string' ? request.path : ''
    const bound = await store.readBound(name)
    const meta = bound?.meta
    let matched = ''
    const entry = (result: string): AuditEntry => ({
      ...entryFor(grant, now(), [
        meta ? name : '(unknown)',
        meta?.origin ?? '',
        meta?.methods.includes(method as never) ? method : '',
        matched,
      ]),
      result,
    })

    // An unknown, a revoked and an invalid name answer alike.
    if (!bound || !meta?.active) {
      audit(entry('refused: credential'))
      throw new Refused('credential')
    }
    let url: URL

    try {
      url = target(meta, method, rawPath)
      matched = meta.pathPrefix
      const body = request.body

      if (body !== undefined && (typeof body !== 'string' || Buffer.byteLength(body) > MAX_BODY))
        throw new Refused('body')
      if (body !== undefined && (method === 'GET' || method === 'DELETE')) throw new Refused('body')
      headersFor(meta, 'x'.repeat(8), request.headers)
    } catch (error) {
      audit(entry(`refused: ${error instanceof Refused ? error.message : 'request'}`))
      throw error
    }
    const { value } = bound
    const planned = entry('sent')
    const { id } = planned

    audit(planned)
    const forms = maskForms(value)

    try {
      let pin: Pin | undefined

      if (!options.resolveTarget) {
        pin = (await resolvePublic(url.hostname, options.resolveAddresses)) ?? undefined
        if (!pin) throw new Refused('destination')
      }
      const sendTo = options.resolveTarget ? options.resolveTarget(meta.origin) : meta.origin
      const response = await transport({
        url: `${sendTo}${url.pathname}${url.search}`,
        method,
        headers: headersFor(meta, value, request.headers),
        body: request.body as string | undefined,
        pin,
      })
      const text = response.body.toString('utf8')

      // The value in an answer, in any form we know, ends the call: no part of it goes back.
      if (
        leaks(text, forms) ||
        response.headers.some(([key, header]) => leaks(key, forms) || leaks(header, forms))
      )
        throw new Refused('response_contains_credential', response.status)
      const headers = response.headers.flatMap(([key, header]) =>
        RESPONSE_HEADERS.has(key.toLowerCase()) ? [[key.toLowerCase(), header] as const] : [],
      )

      try {
        audit({
          ...planned,
          id,
          at: new Date(now()).toISOString(),
          result: `status ${String(response.status)}`,
          bytes: response.body.length,
        })
      } catch {
        /* The request was already recorded before it went out. */
      }

      return { status: response.status, headers: Object.fromEntries(headers), body: text }
    } catch (error) {
      try {
        audit({
          ...planned,
          at: new Date(now()).toISOString(),
          result: error instanceof Refused ? `refused: ${error.message}` : 'failed',
        })
      } catch {
        /* Already recorded as sent. */
      }
      throw error instanceof Refused ? error : new Refused('failed')
    }
  }

  function handle(grant: Served, request: unknown): Promise<unknown> {
    const { op } = (request ?? {}) as { op?: unknown }

    // A grant belongs to the account and server it was made for: with another one, or none, it serves nothing.
    if (!grant.scope || grant.scope !== store.scope()) {
      try {
        audit({
          ...entryFor(grant, now(), ['(unknown)', '', '', '']),
          result: 'refused: credential',
        })
      } catch {
        /* Nothing was sent. */
      }

      return Promise.resolve({ ok: false, error: 'credential' })
    }

    if (op === 'list') return safeList().then((credentials) => ({ ok: true, credentials }))
    if (op !== 'call') return Promise.resolve({ ok: false, error: 'request' })

    return call(grant, request as Record<string, unknown>).then(
      (result) => ({ ok: true, ...result }),
      (error: unknown) =>
        error instanceof Refused
          ? { ok: false, error: error.message, ...(error.status ? { status: error.status } : {}) }
          : { ok: false, error: 'failed' },
    )
  }

  /** A socket for one agent process, shut by `close`, by its lifetime or when the app exits. */
  function grantAgent(grant: Grant) {
    const scope = store.scope()
    const served = serveAgent(
      (request) => handle({ ...grant, scope }, request),
      now() + (options.lifetimeMs ?? GRANT_LIFETIME_MS),
      now,
    )
    const entry = {
      close: () => {
        served.close()
        open.delete(entry)
      },
    }

    open.add(entry)

    return { env: served.env, close: entry.close }
  }

  return {
    grantAgent,
    list: safeList,
    closeAll: () => {
      for (const entry of [...open]) entry.close()
    },
  }
}

export type CredentialBroker = ReturnType<typeof createCredentialBroker>
