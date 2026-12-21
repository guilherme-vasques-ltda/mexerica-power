import { randomUUID } from 'node:crypto'
import { lookup } from 'node:dns/promises'

import { fetchTransport } from './transport.ts'
import { maskForms, maskValue } from './mask.ts'
import { serveAgent } from './socket.ts'

import type { CredentialMeta } from '../../../shared/mexerica/agent-credentials.ts'
import type { CredentialStore } from './store.ts'
import type { AuditEntry, Transport } from './transport.ts'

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
])
const RESPONSE_HEADER_PREFIX = /^x-ratelimit-/iu

export class Refused extends Error {}

export type Grant = { agent: string; conversation?: string }
export type BrokerOptions = {
  store: CredentialStore
  audit: (entry: AuditEntry) => void
  transport?: Transport
  /** For tests: where a request for a fixed origin is actually sent. */
  resolveTarget?: (origin: string) => string
  now?: () => number
  lifetimeMs?: number
}

const isPrivateAddress = (address: string) =>
  /^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/u.test(
    address,
  ) || /^(::1?$|f[cd]|fe[89ab]|::ffff:)/iu.test(address)

const auditPath = (value: string) => {
  const clean = value.split(/[?#]/u)[0] ?? ''

  // eslint-disable-next-line no-control-regex -- control characters never reach the log
  return clean.replace(/[\u0000-\u001f\u007f]/gu, '').slice(0, 200)
}

const within = (prefix: string, pathname: string) =>
  prefix === '/' || pathname === prefix || pathname.startsWith(`${prefix}/`)

export function createCredentialBroker(options: BrokerOptions) {
  const { store, audit } = options
  const transport = options.transport ?? fetchTransport
  const now = options.now ?? Date.now
  const open = new Set<{ close: () => void }>()

  const safeList = () =>
    store
      .list()
      .filter((item) => item.active)
      .map(({ name, origin, methods, pathPrefix, delivery }) => ({
        name,
        origin,
        methods,
        pathPrefix,
        delivery: delivery.kind === 'bearer' ? 'Authorization: Bearer' : delivery.name,
      }))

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

  async function call(grant: Grant, request: Record<string, unknown>) {
    const name = typeof request.name === 'string' ? request.name : ''
    const method = typeof request.method === 'string' ? request.method.toUpperCase() : ''
    const rawPath = typeof request.path === 'string' ? request.path : ''
    const meta = store.find(name)
    const entry = (result: string, id = randomUUID()): AuditEntry => ({
      id,
      at: new Date(now()).toISOString(),
      agent: grant.agent,
      conversation: grant.conversation ?? null,
      credential: meta ? name : '(unknown)',
      destination: meta?.origin ?? '',
      method: auditPath(method).slice(0, 10),
      path: auditPath(rawPath),
      result,
    })

    // An unknown, a revoked and an invalid name answer alike.
    if (!meta?.active) {
      audit(entry('refused: credential'))
      throw new Refused('credential')
    }
    let url: URL

    try {
      url = target(meta, method, rawPath)
      const body = request.body

      if (body !== undefined && (typeof body !== 'string' || Buffer.byteLength(body) > MAX_BODY))
        throw new Refused('body')
      if (body !== undefined && (method === 'GET' || method === 'DELETE')) throw new Refused('body')
      headersFor(meta, 'x'.repeat(8), request.headers)
    } catch (error) {
      audit(entry(`refused: ${error instanceof Refused ? error.message : 'request'}`))
      throw error
    }
    const value = await store.read(name).catch(() => null)

    if (!value || !store.find(name)?.active) {
      audit(entry('refused: credential'))
      throw new Refused('credential')
    }
    const planned = entry('sent')

    const { id } = planned

    audit(planned)
    const forms = maskForms(value)
    const mask = (text: string) => maskValue(text, forms)

    try {
      if (!options.resolveTarget) {
        const addresses = await lookup(url.hostname, { all: true })

        if (addresses.length === 0 || addresses.some(({ address }) => isPrivateAddress(address)))
          throw new Refused('destination')
      }
      const sendTo = options.resolveTarget ? options.resolveTarget(meta.origin) : meta.origin
      const body = request.body as string | undefined
      const response = await transport({
        url: `${sendTo}${url.pathname}${url.search}`,
        method,
        headers: headersFor(meta, value, request.headers),
        body,
      })
      const headers = response.headers.flatMap(([key, text]) =>
        RESPONSE_HEADERS.has(key.toLowerCase()) || RESPONSE_HEADER_PREFIX.test(key)
          ? [[key.toLowerCase(), mask(text)] as const]
          : [],
      )

      try {
        audit({
          ...planned,
          id,
          at: new Date(now()).toISOString(),
          result: `status ${String(response.status)}`,
        })
      } catch {
        /* The request was already recorded before it went out. */
      }

      return {
        status: response.status,
        headers: Object.fromEntries(headers),
        body: mask(response.body.toString('utf8')),
      }
    } catch (error) {
      try {
        audit({ ...planned, at: new Date(now()).toISOString(), result: 'failed' })
      } catch {
        /* Already recorded as sent. */
      }
      throw error instanceof Refused ? error : new Refused('failed')
    }
  }

  function handle(grant: Grant, request: unknown): Promise<unknown> {
    const { op } = (request ?? {}) as { op?: unknown }

    if (op === 'list') return Promise.resolve({ ok: true, credentials: safeList() })
    if (op !== 'call') return Promise.resolve({ ok: false, error: 'request' })

    return call(grant, request as Record<string, unknown>).then(
      (result) => ({ ok: true, ...result }),
      (error: unknown) => ({
        ok: false,
        error: error instanceof Refused ? error.message : 'failed',
      }),
    )
  }

  /** A socket for one agent process, shut by `close`, by its lifetime or when the app exits. */
  function grantAgent(grant: Grant) {
    const served = serveAgent(
      (request) => handle(grant, request),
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
