// The management area's private entry: a Hono app of its own, on its own port, never mounted on
// the public API. In order, every request must carry the panel Worker's signature (checked before
// the body or the database), name an operation from the closed list, hold a live session of an
// account with a live grant and the operation's capability, stay under the operator's limit, and
// be recorded before anything is answered.
import { Hono } from 'hono'

import { logError } from '@/lib/observability'

import { recordGestaoEntry } from './audit'
import { authorizeGestao } from './authorize'
import { bodyMatches, EMPTY_BODY_HASH, NonceMemory, verifyChannel } from './channel'
import { gestaoMe } from './contract'
import { finishGestaoPasskey, requestGestaoCode, verifyGestaoCode } from './login'
import { endGestaoSession } from './sessions'
import { createSignInSteps } from './sign-in'

import type { GestaoAuditEntry } from './audit'
import type { GestaoDecision } from './authorize'
import type { GestaoCapability } from './contract'
import type { GestaoEntrySettings } from '@/config/mexerica-gestao'
import type { Context } from 'hono'

type Allowed = Extract<GestaoDecision, { ok: true }>

type Operation = {
  action: string
  capability: GestaoCapability
  run: (input: { decision: Allowed; token: string; now: Date }) => Promise<unknown>
}

const MAX_BODY = 32 * 1024

type Deps = {
  settings: () => GestaoEntrySettings | null
  authorize?: typeof authorizeGestao
  record?: typeof recordGestaoEntry
  endSession?: typeof endGestaoSession
  login?: {
    requestCode?: typeof requestGestaoCode
    verifyCode?: typeof verifyGestaoCode
    finishPasskey?: typeof finishGestaoPasskey
  }
  /** Sign-in requests per forwarded address per 10 minutes. */
  signInPerAddress?: number
  nonces?: NonceMemory
  now?: () => Date
  /** Requests per operator per minute. */
  perMinute?: number
}

type Vars = { correlationId: string }

const NO_STORE = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
}

export function createGestaoApp(deps: Deps) {
  const authorize = deps.authorize ?? authorizeGestao
  const record = deps.record ?? recordGestaoEntry
  const endSession = deps.endSession ?? endGestaoSession
  const nonces = deps.nonces ?? new NonceMemory()
  const now = deps.now ?? (() => new Date())
  const perMinute = deps.perMinute ?? 120
  const windows = new Map<string, { start: number; count: number }>()
  /** Requests turned away at the channel: counted here, never written to the database. */
  const unsigned = { count: 0 }
  const signInPerAddress = deps.signInPerAddress ?? 20
  const signInWindows = new Map<string, { start: number; count: number }>()
  const signIn = createSignInSteps({
    requestCode: deps.login?.requestCode ?? requestGestaoCode,
    verifyCode: deps.login?.verifyCode ?? verifyGestaoCode,
    finishPasskey: deps.login?.finishPasskey ?? finishGestaoPasskey,
    endSession,
  })

  /** The closed list. Keys are method and exact path; nothing else is served. */
  const operations: Record<string, Operation> = {
    'GET /v1/me': {
      action: 'me.read',
      capability: 'self.read',
      run: ({ decision }) => Promise.resolve(gestaoMe(decision.operator)),
    },
    'POST /v1/session/logout': {
      action: 'session.end',
      capability: 'self.read',
      run: async ({ token, now: at }) => ({ ended: await endSession(token, at) }),
    },
  }

  const overLimit = (operatorId: string, at: number) => {
    const window = windows.get(operatorId)

    if (!window || at - window.start >= 60_000) {
      windows.set(operatorId, { start: at, count: 1 })

      return false
    }
    window.count += 1

    return window.count > perMinute
  }

  const app = new Hono<{ Variables: Vars }>()

  const refuse = async (
    c: Context<{ Variables: Vars }>,
    status: 400 | 401 | 403 | 429,
    entry: Omit<GestaoAuditEntry, 'at' | 'correlationId' | 'outcome'>,
    code: string,
  ) => {
    await record({
      ...entry,
      at: now(),
      correlationId: c.get('correlationId'),
      outcome: 'refused',
    }).catch((error: unknown) => {
      logError('gestao.audit.refusal_not_recorded', error)
    })

    return c.json({ error: { code } }, status)
  }

  app.use('*', async (c, next) => {
    c.set('correlationId', crypto.randomUUID())
    await next()
    for (const [name, value] of Object.entries(NO_STORE)) c.header(name, value)
    c.header('X-Request-Id', c.get('correlationId'))
  })

  app.all('*', async (c) => {
    const settings = deps.settings()
    const url = new URL(c.req.url)
    // The target exactly as received: what the Worker signed. One that parsing would change
    // (dot segments, an encoded slash and the like) is refused rather than signed differently.
    const scheme = c.req.url.indexOf('//')
    const raw = scheme === -1 ? '' : c.req.url.slice(c.req.url.indexOf('/', scheme + 2))
    const channel = settings
      ? verifyChannel(
          {
            method: c.req.method,
            target: raw,
            header: (n) => c.req.header(n),
          },
          settings.channelKeys,
          nonces,
          now().getTime(),
        )
      : null

    if (!channel?.ok) {
      unsigned.count += 1

      return c.json({ error: { code: 'not_found' } }, 404)
    }
    const exact = raw === url.pathname && !url.search
    const key = `${c.req.method} ${url.pathname}`
    const operation = exact ? operations[key] : undefined
    const step = exact ? signIn[key] : undefined

    if (!operation && !step) return c.json({ error: { code: 'not_found' } }, 404)
    // A read carries no body: the signed hash must be the empty one, and nothing may follow.
    if (
      c.req.method === 'GET' &&
      (channel.bodyHash !== EMPTY_BODY_HASH || Number(c.req.header('Content-Length') ?? '0') !== 0)
    )
      return c.json({ error: { code: 'bad_request' } }, 400)
    let parsed: Record<string, unknown> = {}

    if (c.req.method !== 'GET') {
      const type = c.req.header('Content-Type') ?? ''
      const length = Number(c.req.header('Content-Length') ?? '0')

      if (!type.startsWith('application/json') || !Number.isFinite(length) || length > MAX_BODY)
        return c.json({ error: { code: 'bad_request' } }, 400)
      const body = new Uint8Array(await c.req.arrayBuffer())

      if (body.byteLength > MAX_BODY || !bodyMatches(body, channel.bodyHash))
        return c.json({ error: { code: 'bad_request' } }, 400)
      try {
        const value: unknown = JSON.parse(new TextDecoder().decode(body))

        if (!value || typeof value !== 'object' || Array.isArray(value))
          throw new TypeError('not an object')
        parsed = value as Record<string, unknown>
      } catch {
        return c.json({ error: { code: 'bad_request' } }, 400)
      }
    }
    const at = now()

    if (step) {
      const address = channel.clientIp ?? 'unknown'
      const window = signInWindows.get(address)

      if (!window || at.getTime() - window.start >= 10 * 60_000)
        signInWindows.set(address, { start: at.getTime(), count: 1 })
      else if (++window.count > signInPerAddress)
        return step.action === 'session.code'
          ? c.json({ ok: true }, 202)
          : c.json({ error: { code: 'rate_limited' } }, 429)
      const correlationId = c.get('correlationId')
      const note = (outcome: 'allowed' | 'refused', reason: string) =>
        record({
          action: step.action,
          operatorId: null,
          role: null,
          at,
          correlationId,
          outcome,
          reason,
        }).then(
          () => true,
          (error: unknown) => {
            logError('gestao.audit.sign_in_not_recorded', error)

            return false
          },
        )
      const answer = await step.run({
        body: parsed,
        clientIp: channel.clientIp,
        origin: settings!.origin,
        now: at,
        record: note,
      })

      return c.json(answer.body, answer.status)
    }
    if (!operation) return c.json({ error: { code: 'not_found' } }, 404)
    const base = { action: operation.action }
    const decision = await authorize(channel.session, at)

    if (!decision.ok)
      return refuse(
        c,
        decision.status,
        { ...base, operatorId: null, role: null, reason: decision.reason },
        decision.status === 401 ? 'unauthorized' : 'forbidden',
      )
    const who = { operatorId: decision.operator.id, role: decision.operator.role }

    if (!decision.capabilities.includes(operation.capability))
      return refuse(c, 403, { ...base, ...who, reason: 'capability' }, 'forbidden')
    if (overLimit(decision.operator.id, at.getTime()))
      return refuse(c, 429, { ...base, ...who, reason: 'rate-limited' }, 'rate_limited')
    try {
      await record({
        ...base,
        ...who,
        at,
        correlationId: c.get('correlationId'),
        outcome: 'allowed',
      })
    } catch (error) {
      logError('gestao.audit.unavailable', error)

      return c.json({ error: { code: 'audit_unavailable' } }, 503)
    }

    return c.json(await operation.run({ decision, token: channel.session ?? '', now: at }))
  })

  return { app, unsigned }
}
