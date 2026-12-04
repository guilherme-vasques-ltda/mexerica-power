// IA do Mexerica on this computer's OpenCode. The server offers its route names; OpenCode reaches
// them through a relay on this computer's loopback, which signs each request with the person's own
// session. Neither the session nor the gateway's token reaches the agent: it only gets the relay's
// key, made fresh on every start of the app, in its environment.

import { randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import path from 'node:path'

import type { RuntimeProcess } from '../local-runtime/controller-types.ts'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'

export const MEXERICA_AI_PROVIDER_ID = 'mexerica'
export const MEXERICA_AI_PROVIDER_NAME = 'IA do Mexerica'
export const MEXERICA_AI_KEY_ENV = 'MEXERICA_AI_KEY'

const API_KEY = `{env:${MEXERICA_AI_KEY_ENV}}`
const MODEL_ID = /^[\w.:@-]{1,100}$/u
const MAX_BODY = 16 * 1024 * 1024
const CAPABILITIES_TIMEOUT_MS = 10_000

/** The account a request goes out as, as the app's request context gives it. */
export type MexericaAiAccount = { api: string; token: string | null; userId: string | null }

export type MexericaAiOffer = { baseURL: string; models: string[] }

type Config = { provider?: Record<string, unknown>; model?: unknown; [key: string]: unknown }

/** The route names the server offers this account; none when it offers nothing or cannot say. */
export async function offeredModels(
  account: MexericaAiAccount,
  fetchImpl: typeof fetch = fetch,
): Promise<string[]> {
  if (!account.token) return []
  try {
    const res = await fetchImpl(`${account.api}/mexerica-ai/capabilities`, {
      headers: { Authorization: `Bearer ${account.token}` },
      signal: AbortSignal.timeout(CAPABILITIES_TIMEOUT_MS),
    })

    if (!res.ok) return []
    const body = (await res.json()) as { mexericaAi?: { version?: unknown; models?: unknown } }
    const models = body.mexericaAi?.version === 1 ? body.mexericaAi.models : undefined

    return Array.isArray(models)
      ? [...new Set(models.filter((m): m is string => typeof m === 'string' && MODEL_ID.test(m)))]
      : []
  } catch {
    return []
  }
}

/** OpenCode's config with the IA do Mexerica entry for this offer, or without it when none. */
export function mexericaAiOpenCodeConfig(config: Config, offer: MexericaAiOffer | null): Config {
  const { [MEXERICA_AI_PROVIDER_ID]: _previous, ...providers } = config.provider ?? {}
  const next: Config = { ...config, provider: providers }
  const picked = typeof config.model === 'string' ? config.model : ''
  const ours = picked.startsWith(`${MEXERICA_AI_PROVIDER_ID}/`)

  if (offer) {
    providers[MEXERICA_AI_PROVIDER_ID] = {
      npm: '@ai-sdk/openai-compatible',
      name: MEXERICA_AI_PROVIDER_NAME,
      options: { baseURL: offer.baseURL, apiKey: API_KEY },
      models: Object.fromEntries(offer.models.map((id) => [id, { name: id }])),
    }
  }
  if (ours && !offer?.models.some((id) => picked === `${MEXERICA_AI_PROVIDER_ID}/${id}`)) {
    delete next.model
  }
  if (Object.keys(providers).length === 0) delete next.provider

  return next
}

function applyOpenCodeConfig(home: string, offer: MexericaAiOffer | null): void {
  const file = path.join(home, '.config', 'opencode', 'opencode.json')
  let current: Config | undefined

  try {
    current = JSON.parse(readFileSync(file, 'utf8')) as Config
  } catch {
    current = undefined
  }
  if (!current && !offer) return
  const next = mexericaAiOpenCodeConfig(current ?? {}, offer)

  if (JSON.stringify(next) === JSON.stringify(current)) return
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 })
}

const sameKey = (given: string, key: string) => {
  const a = Buffer.from(given)
  const b = Buffer.from(key)

  return a.length === b.length && timingSafeEqual(a, b)
}

// eslint-disable-next-line sonarjs/no-hardcoded-ip -- loopback allowlist for the local relay
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

function reply(res: ServerResponse, status: number, code: string, message: string) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(JSON.stringify({ error: { message, type: 'mexerica_ai_error', code } }))
}

async function readBody(req: IncomingMessage): Promise<Buffer | null> {
  const chunks: Buffer[] = []
  let size = 0

  for await (const chunk of req) {
    size += (chunk as Buffer).length
    if (size > MAX_BODY) return null
    chunks.push(chunk as Buffer)
  }

  return Buffer.concat(chunks)
}

const ROUTES = new Map([
  ['GET /v1/models', '/mexerica-ai/v1/models'],
  ['POST /v1/chat/completions', '/mexerica-ai/v1/chat/completions'],
])

export type MexericaAi = {
  /** Writes or removes OpenCode's entry for this agent home; the variables its launch needs. */
  prepare: (provider: string, agentHome: string | undefined) => Promise<Record<string, string>>
  close: () => void
}

/**
 * IA do Mexerica for the signed-in account's own OpenCode. Another account's runtime on this
 * computer gets nothing, and a key handed to one account stops working once another signs in:
 * its requests would otherwise count against someone else.
 */
export function createMexericaAi(deps: {
  account: () => Promise<MexericaAiAccount>
  fetch?: typeof fetch
}): MexericaAi {
  const fetchImpl = deps.fetch ?? fetch
  const keys = new Map<string, string>()
  const keyFor = (userId: string) => {
    const key = keys.get(userId) ?? randomBytes(32).toString('base64url')

    keys.set(userId, key)

    return key
  }
  let server: Server | undefined
  let port: Promise<number> | undefined

  const relay = async (req: IncomingMessage, res: ServerResponse) => {
    const target = ROUTES.get(`${req.method} ${(req.url ?? '').split('?')[0]}`)
    const auth = req.headers.authorization ?? ''
    const holder = [...keys].find(([, key]) => sameKey(auth, `Bearer ${key}`))?.[0]

    if (!LOOPBACK.has(req.socket.remoteAddress ?? '') || !holder) {
      reply(res, 401, 'unauthorized', 'Unknown caller')

      return
    }
    if (!target) {
      reply(res, 404, 'not_found', 'Not found')

      return
    }
    const body = req.method === 'POST' ? await readBody(req) : undefined

    if (body === null) {
      reply(res, 413, 'payload_too_large', 'Request body is too large')

      return
    }
    const account = await deps.account()

    if (!account.token || account.userId !== holder) {
      reply(res, 401, 'signed_out', 'Sign in to the app to use IA do Mexerica')

      return
    }
    const abort = new AbortController()

    res.on('close', () => abort.abort())
    let upstream: Response

    try {
      upstream = await fetchImpl(`${account.api}${target}`, {
        method: req.method,
        headers: { Authorization: `Bearer ${account.token}`, 'content-type': 'application/json' },
        ...(body ? { body } : {}),
        signal: abort.signal,
      })
    } catch {
      if (!res.headersSent) {
        reply(res, 502, 'mexerica_ai_unavailable', 'IA do Mexerica is unavailable right now.')
      }

      return
    }
    res.writeHead(upstream.status, {
      'content-type': upstream.headers.get('content-type') ?? 'application/json',
      'cache-control': 'no-store',
    })
    const reader = upstream.body?.getReader()

    try {
      for (;;) {
        const chunk = await reader?.read()

        if (!chunk || chunk.done) break
        res.write(chunk.value)
      }
    } catch {
      // The person or the server ended the request; nothing left to pass on.
    }
    res.end()
  }

  const listen = () => {
    port ??= new Promise<number>((resolve, reject) => {
      const started = createServer((req, res) => {
        relay(req, res).catch(() => {
          if (!res.headersSent) reply(res, 500, 'relay_failed', 'IA do Mexerica relay failed')
          else res.end()
        })
      })

      started.once('error', (error) => {
        port = undefined
        reject(error)
      })
      started.listen(0, '127.0.0.1', () => {
        server = started
        const address = started.address()

        resolve(typeof address === 'object' && address ? address.port : 0)
      })
    })

    return port
  }

  return {
    async prepare(provider, agentHome): Promise<Record<string, string>> {
      if (provider !== 'opencode' || !agentHome) return {}
      const account = await deps.account()
      const runtimeUser = path.basename(path.dirname(agentHome))
      const own = Boolean(account.userId) && runtimeUser === account.userId
      const models = own ? await offeredModels(account, fetchImpl) : []
      const offer =
        models.length > 0 ? { baseURL: `http://127.0.0.1:${await listen()}/v1`, models } : null

      try {
        applyOpenCodeConfig(agentHome, offer)
      } catch {
        return {}
      }

      return offer && account.userId ? { [MEXERICA_AI_KEY_ENV]: keyFor(account.userId) } : {}
    },
    close() {
      server?.close()
      server = undefined
      port = undefined
    },
  }
}

/** A runtime process whose OpenCode gets IA do Mexerica when the server offers it to its owner. */
export function withMexericaAi(process: RuntimeProcess, ai: MexericaAi): RuntimeProcess {
  return {
    start: async (options) => {
      const env = await ai.prepare(options.provider, options.agentHome).catch(() => ({}))

      return process.start(
        Object.keys(env).length > 0
          ? { ...options, secretEnv: { ...options.secretEnv, ...env } }
          : options,
      )
    },
    stop: () => process.stop(),
    onExit: (listener) => process.onExit(listener),
  }
}
