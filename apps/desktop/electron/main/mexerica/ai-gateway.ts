// IA do Mexerica on this computer's OpenCode. The server offers its route names; OpenCode reaches
// them through a relay on this computer's loopback. Each request carries the IA do Mexerica token
// the runtime holds for the turn that made it, which the server takes only while that turn runs
// and counts for whoever the turn belongs to. The relay only answers a key handed to one running runtime of the signed-in
// account; the key ends with that runtime and with the sign-in. OpenCode gets IA do Mexerica from a
// config file of ours, layered over the person's own through OPENCODE_CONFIG: their files are never
// written.

import { randomBytes } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import path from 'node:path'

import {
  MEXERICA_AI_KEY_ENV,
  MEXERICA_AI_PROVIDER_ID,
  MEXERICA_AI_TURN_HEADER,
  mexericaAiConfigFile,
  mexericaAiOpenCodeConfig,
  personalModel,
  offeredModels,
  personalEntry,
} from './ai-gateway-config.ts'
import { LOOPBACK, readBody, reply, ROUTES, sameKey, turnToken } from './ai-gateway-relay.ts'

import type { MexericaAiAccount } from './ai-gateway-config.ts'
import type { RuntimeProcess } from '../local-runtime/controller-types.ts'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'

export * from './ai-gateway-config.ts'

/** What one runtime start gets, and how to take it back. */
export type MexericaAiGrant = { env: Record<string, string>; release: () => void }

type Launch = { provider: string; agentHome: string; openabHome: string }

const NOTHING: MexericaAiGrant = { env: {}, release: () => {} }

type Holder = { userId: string; credentials: string; requests: Set<AbortController> }

export type MexericaAi = {
  /** A runtime start's variables and key; release ends the key and every request made with it. */
  start: (launch: Launch) => Promise<MexericaAiGrant>
  /** What a model probe for this agent home may list: only what its running runtime can use. */
  probe: (
    provider: string,
    agentHome: string,
  ) => Promise<{ env: Record<string, string>; models: string[] }>
  /** Follows the sign-in: a different account, or none, ends every key and request. */
  follow: (userId: string | null) => void
  close: () => void
}

/**
 * IA do Mexerica for the signed-in account's own OpenCode. Another account's runtime on this
 * computer gets nothing, a key works only while its runtime runs and its account stays signed
 * in, and a start that began before a sign-out hands nothing out.
 */
export function createMexericaAi(deps: {
  account: () => Promise<MexericaAiAccount>
  fetch?: typeof fetch
}): MexericaAi {
  const fetchImpl = deps.fetch ?? fetch
  const holders = new Map<string, Holder>()
  const live = new Map<string, { key: string; models: string[] }>()
  let signedIn: string | null | undefined
  let epoch = 0
  let server: Server | undefined
  let port: Promise<number> | undefined

  const shut = () => {
    server?.close()
    server?.closeAllConnections()
    server = undefined
    port = undefined
  }
  const revoke = (key: string) => {
    const holder = holders.get(key)

    if (!holder) return
    holders.delete(key)
    for (const request of holder.requests) request.abort()
    for (const [home, entry] of live) if (entry.key === key) live.delete(home)
    if (holders.size === 0) shut()
  }
  const revokeAll = () => {
    epoch += 1
    for (const key of holders.keys()) revoke(key)
    live.clear()
    shut()
  }

  const relay = async (req: IncomingMessage, res: ServerResponse) => {
    const target = ROUTES.get(`${req.method} ${(req.url ?? '').split('?')[0]}`)
    const auth = req.headers.authorization ?? ''
    const key = [...holders.keys()].find((each) => sameKey(auth, `Bearer ${each}`))
    const holder = key ? holders.get(key) : undefined

    if (!LOOPBACK.has(req.socket.remoteAddress ?? '') || !key || !holder) {
      reply(res, 401, 'unauthorized', 'Unknown caller')

      return
    }
    if (!target) {
      reply(res, 404, 'not_found', 'Not found')

      return
    }
    const token = turnToken(req.headers[MEXERICA_AI_TURN_HEADER], holder.credentials)

    if (!token) {
      reply(res, 401, 'turn_required', 'IA do Mexerica answers only an agent conversation turn')

      return
    }
    const body = req.method === 'POST' ? await readBody(req) : undefined

    if (body === null) {
      reply(res, 413, 'payload_too_large', 'Request body is too large')

      return
    }
    const account = await deps.account()

    if (!holders.has(key) || !account.token || account.userId !== holder.userId) {
      reply(res, 401, 'signed_out', 'Sign in to the app to use IA do Mexerica')

      return
    }
    const abort = new AbortController()

    holder.requests.add(abort)
    res.on('close', () => {
      abort.abort()
      holder.requests.delete(abort)
    })
    let upstream: Response

    try {
      upstream = await fetchImpl(`${account.api}${target}`, {
        method: req.method,
        headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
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
    } catch (error) {
      // A cut stream must not look finished: OpenCode sees the connection fail, not a clean end.
      res.destroy(error instanceof Error ? error : new Error('IA do Mexerica stream ended'))

      return
    }
    res.end()
  }

  const listen = () => {
    port ??= new Promise<number>((resolve, reject) => {
      const started = createServer((req, res) => {
        relay(req, res).catch(() => {
          if (!res.headersSent) reply(res, 500, 'relay_failed', 'IA do Mexerica relay failed')
          else res.destroy()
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
    async start({ provider, agentHome, openabHome }): Promise<MexericaAiGrant> {
      if (provider !== 'opencode') return NOTHING
      const began = epoch
      const account = await deps.account()
      const userId = account.userId
      const own = Boolean(userId) && path.basename(path.dirname(agentHome)) === userId
      const models = own && !personalEntry(agentHome) ? await offeredModels(account, fetchImpl) : []

      if (!userId || models.length === 0 || epoch !== began) return NOTHING
      const baseURL = `http://127.0.0.1:${await listen()}/v1`
      const file = mexericaAiConfigFile(agentHome)

      if (epoch !== began) return NOTHING
      mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
      writeFileSync(
        file,
        `${JSON.stringify(mexericaAiOpenCodeConfig({ baseURL, models }, personalModel(agentHome)), null, 2)}\n`,
        {
          mode: 0o600,
        },
      )
      const key = randomBytes(32).toString('base64url')

      holders.set(key, {
        userId,
        credentials: path.resolve(openabHome, '.openab', 'credentials'),
        requests: new Set(),
      })
      live.set(agentHome, { key, models })

      return {
        env: { [MEXERICA_AI_KEY_ENV]: key, OPENCODE_CONFIG: file },
        release: () => revoke(key),
      }
    },
    probe(provider, agentHome) {
      const running = provider === 'opencode' ? live.get(agentHome) : undefined
      const env: Record<string, string> = running
        ? {
            OPENCODE_CONFIG: mexericaAiConfigFile(agentHome),
            [MEXERICA_AI_KEY_ENV]: randomBytes(32).toString('base64url'),
          }
        : {}

      return Promise.resolve({
        env,
        models: (running?.models ?? []).map((id) => `${MEXERICA_AI_PROVIDER_ID}/${id}`),
      })
    },
    follow(userId) {
      if (signedIn !== undefined && userId !== signedIn) revokeAll()
      signedIn = userId
    },
    close: revokeAll,
  }
}

/** A runtime process whose OpenCode gets IA do Mexerica while it runs, and loses it when it stops. */
export function withMexericaAi(process: RuntimeProcess, ai: MexericaAi): RuntimeProcess {
  let release = NOTHING.release
  const end = () => {
    release()
    release = NOTHING.release
  }

  process.onExit(end)

  return {
    start: async (options) => {
      end()
      const own = options.secretEnv?.OPENCODE_CONFIG
      const grant = own ? NOTHING : await ai.start(options).catch(() => NOTHING)

      release = grant.release
      try {
        return await process.start(
          Object.keys(grant.env).length > 0
            ? { ...options, secretEnv: { ...options.secretEnv, ...grant.env } }
            : options,
        )
      } catch (error) {
        end()
        throw error
      }
    },
    stop: async () => {
      end()
      await process.stop()
    },
    onExit: (listener) => process.onExit(listener),
  }
}
