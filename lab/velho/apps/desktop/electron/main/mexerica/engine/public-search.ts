import { isIP } from 'node:net'

import { isSafeHttpsUrl } from '@mexerica/chat-ui'

import { compatibleBaseUrl, compatibleHeaders } from '../compatible-provider-bridge.ts'

import type { Identity } from './profile.ts'
import type { Turn } from './turn.ts'

const endpoint = 'https://api.anthropic.com/v1/messages'
const apiVersion = '2026-10-21'
const maxTokens = 512
const maxBytes = 256 * 1024
const domain = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/u
const scopeKeys = [
  'team',
  'bot',
  'runtime',
  'turn',
  'payer',
  'model',
  'connection',
  'revision',
] as const

type Scope = Record<(typeof scopeKeys)[number], string>
type Search = Scope & {
  signal: AbortSignal
  check: () => void
  key: () => Promise<string | null>
  claim: () => Promise<unknown>
  fetch?: typeof globalThis.fetch
  now?: () => number
}

const unavailable = () => new Error('The AI could not complete this request.')
const fields = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
const nonempty = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0
const positiveInt = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0

function searchHint(token: string) {
  try {
    const encoded = token.split('.')[1]

    if (encoded && encoded.length <= 24_000) {
      const claims = fields(JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')))
      const engine = fields(claims.engine)

      if (
        claims.aud === 'mexerica-engine' &&
        (engine.publicSearch === true || engine.publicSearch === 'blocked') &&
        nonempty(engine.turn)
      )
        return { turn: engine.turn, blocked: engine.publicSearch === 'blocked' }
    }
  } catch {
    return
  }
}

export function turnPublicSearch(turn: Turn, identity: Identity) {
  const access = turn.access
  const hint = access && searchHint(access.token())

  if (!access || !hint) return
  const { team, chat: bot } = access
  const { owner: payer, device, server } = identity
  const runtime = `local_${payer}_${device}_mexerica-engine_${access.instanceId}`

  return {
    team,
    bot,
    payer,
    runtime,
    connection: access.instanceId,
    ...hint,
    async claim(binding: { model: string; revision: string }, signal: AbortSignal) {
      const url = `${compatibleBaseUrl(server)}/agent-sessions/${bot}/teams/${team}/mcp-tools`
      const token = access.token()

      const latest = searchHint(token)

      if (latest?.turn !== hint.turn || latest.blocked) throw unavailable()
      const response = await fetch(url, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        redirect: 'error',
        signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: {
            name: 'engine_public_search',
            arguments: { v: 1, runtime, connection: access.instanceId, ...binding },
          },
        }),
      })
      const reply = fields(await responseJson(response))
      const result = fields(reply.result)

      if (reply.id !== 1 || reply.jsonrpc !== '2.0' || 'error' in reply || result.isError === true)
        throw unavailable()

      return result.structuredContent
    },
  }
}

function authorization(value: unknown, expected: Scope, now: number) {
  const data = fields(value)
  const {
    channel,
    query,
    blockedDomains,
    priceRevision,
    anthropicVersion,
    maxCostMicros,
    reservedCostMicros,
    maxOutputTokensPerSample,
    expiresAt,
  } = data

  if (
    data.v !== 1 ||
    !scopeKeys.every((key) => nonempty(expected[key]) && data[key] === expected[key]) ||
    !nonempty(channel) ||
    !nonempty(query) ||
    query.length > 500 ||
    /\p{Cc}/u.test(query) ||
    !nonempty(priceRevision) ||
    anthropicVersion !== apiVersion ||
    !positiveInt(maxCostMicros) ||
    !positiveInt(reservedCostMicros) ||
    reservedCostMicros > maxCostMicros ||
    maxOutputTokensPerSample !== maxTokens ||
    !positiveInt(expiresAt) ||
    expiresAt <= now ||
    !Array.isArray(blockedDomains) ||
    blockedDomains.length > 100 ||
    !blockedDomains.every((entry): entry is string => nonempty(entry) && domain.test(entry))
  )
    throw unavailable()

  return { channel, query, blockedDomains, expiresAt, anthropicVersion, maxOutputTokensPerSample }
}

function sourceUrl(raw: unknown, denied: readonly string[]) {
  if (typeof raw !== 'string' || !isSafeHttpsUrl(raw) || /[<>\\]/u.test(raw)) return
  const url = new URL(raw)
  const host = url.hostname.replace(/\.$/u, '').toLowerCase()

  if (
    !domain.test(host) ||
    isIP(host) ||
    url.port ||
    /(?:^|\.)(?:localhost|local|internal|test|onion|invalid)$/u.test(host) ||
    denied.some((entry) => host === entry || host.endsWith(`.${entry}`))
  )
    return

  return url.href
}

function prose(raw: string) {
  return raw
    .replace(/\S+/gu, (word) => (word.includes('://') || /www\./iu.test(word) ? '' : word))
    .replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, ' ')
    .replace(/[\\`*_{}[\]()<>\-+!#|~.@:]/gu, '\\$&')
    .trim()
}

function render(value: unknown, denied: readonly string[]) {
  const { content, stop_reason: stop, usage } = fields(value)

  if (
    stop !== 'end_turn' ||
    !Array.isArray(content) ||
    fields(fields(usage).server_tool_use).web_search_requests !== 1
  )
    throw unavailable()

  const ids = new Map<string, number>()
  const lines: string[] = []

  for (const raw of content) {
    const { type, text, citations } = fields(raw)

    if (type !== 'text' || !nonempty(text) || !Array.isArray(citations)) continue
    const words = prose(text)

    if (!words) continue
    const links = new Set<string>()

    for (const citation of citations) {
      const { type, url } = fields(citation)
      const href = type === 'web_search_result_location' ? sourceUrl(url, denied) : undefined

      if (!href) continue
      const number = ids.get(href) ?? ids.size + 1

      if (number > 8) continue
      ids.set(href, number)
      links.add(`[${number}](<${href}>)`)
    }
    if (links.size) lines.push([words, ...links].join(' '))
  }
  if (!lines.length) throw unavailable()

  return lines.join('\n\n')
}

async function responseJson(response: Response, forbidden?: string) {
  if (
    !response.ok ||
    !response.body ||
    !response.headers.get('content-type')?.startsWith('application/json')
  )
    throw unavailable()
  const reader = (response.body as ReadableStream<Uint8Array>).getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let text = ''
  let bytes = 0

  try {
    for (;;) {
      const { value, done } = await reader.read()

      if (done) {
        const raw = text + decoder.decode()

        if (forbidden && raw.includes(forbidden)) throw unavailable()

        return JSON.parse(raw) as unknown
      }
      bytes += value.byteLength
      if (bytes > maxBytes) throw unavailable()
      text += decoder.decode(value, { stream: true })
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
}

export async function publicSearch(request: Search) {
  const { check, signal, claim, key, now = Date.now, fetch: post = globalThis.fetch } = request
  const current = () => {
    signal.throwIfAborted()
    check()
  }

  current()
  const credential = await key()

  current()
  if (!credential?.startsWith('sk-ant-api')) throw unavailable()
  const grant = authorization(await claim(), request, now())

  if ((await key()) !== credential) throw unavailable()
  current()
  if (grant.expiresAt <= now()) throw unavailable()
  const response = await post(endpoint, {
    method: 'POST',
    headers: {
      ...compatibleHeaders('anthropic-messages', credential),
      'anthropic-version': grant.anthropicVersion,
      'content-type': 'application/json',
    },
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    body: JSON.stringify({
      model: request.model,
      max_tokens: grant.maxOutputTokensPerSample,
      service_tier: 'standard_only',
      messages: [{ role: 'user', content: grant.query }],
      tools: [
        {
          type: 'web_search_20250305',
          name: 'web_search',
          max_uses: 1,
          ...(grant.blockedDomains.length ? { blocked_domains: grant.blockedDomains } : {}),
        },
      ],
    }),
  })
  const markdown = render(await responseJson(response, credential), grant.blockedDomains)

  current()
  if (markdown.includes(credential)) throw unavailable()

  return { channel: grant.channel, markdown }
}
