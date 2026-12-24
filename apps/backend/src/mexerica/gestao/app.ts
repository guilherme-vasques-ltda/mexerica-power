// The management area's private entry: a Hono app of its own, on its own port, never mounted on
// the public API. In order, every request must carry the panel Worker's signature (checked before
// the body or the database), name an operation from the closed list, hold a live session of an
// account with a live grant and the operation's capability, stay under the operator's limit, and
// be recorded before anything is answered.
import { Hono } from 'hono'

import { logError } from '@/lib/observability'

import { recordGestaoEntry } from './audit'
import { authorizeGestao } from './authorize'
import { readLimited } from './body'
import { accountCodeFor } from './connector-report'
import {
  bodyMatches,
  CHANNEL_HEADERS,
  EMPTY_BODY_HASH,
  NonceMemory,
  verifyChannel,
} from './channel'
import { claimNonce as claimSharedNonce } from './nonces'
import { finishGestaoPasskey, requestGestaoCode, verifyGestaoCode } from './login'
import { createOperations, termHmacFor } from './operations'
import { endGestaoSession } from './sessions'
import { createSignInSteps } from './sign-in'
import { WindowLimit } from './window-limit'

import type { GestaoAuditEntry } from './audit'
import type { Operation } from './operations'
import type { GestaoEntrySettings } from '@/config/mexerica-gestao'
import type { Context } from 'hono'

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
  claimNonce?: typeof claimSharedNonce
  now?: () => Date
  /** Requests per operator per minute. */
  perMinute?: number
  /** Searches per operator per 10 minutes. */
  searchesPer10Minutes?: number
  /** Reads by id (records, usage, access) per operator per 10 minutes. */
  readsPer10Minutes?: number
  /** Doubles for what the operations read. */
  data?: Pick<
    Parameters<typeof createOperations>[0],
    | 'overview'
    | 'list'
    | 'find'
    | 'account'
    | 'team'
    | 'connectors'
    | 'people'
    | 'personActions'
  >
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
  const claimNonce = deps.claimNonce ?? claimSharedNonce
  const now = deps.now ?? (() => new Date())
  const general = new WindowLimit(deps.perMinute ?? 120, 60_000)
  const searches = new WindowLimit(deps.searchesPer10Minutes ?? 30, 10 * 60_000)
  const reads = new WindowLimit(deps.readsPer10Minutes ?? 120, 10 * 60_000)
  /** Requests turned away at the channel: counted here, never written to the database. */
  const unsigned = { count: 0 }
  const signInLimit = new WindowLimit(deps.signInPerAddress ?? 20, 10 * 60_000)
  const signIn = createSignInSteps({
    requestCode: deps.login?.requestCode ?? requestGestaoCode,
    verifyCode: deps.login?.verifyCode ?? verifyGestaoCode,
    finishPasskey: deps.login?.finishPasskey ?? finishGestaoPasskey,
    endSession,
  })

  /** The closed list. Keys are method and exact path; nothing else is served. */
  const operations: Record<string, Operation> = createOperations({
    endSession,
    termHmac: (term) => {
      const entry = deps.settings()
      const key = entry?.termKey ?? entry?.channelKeys[0]

      return key ? termHmacFor(key)(term) : ''
    },
    // Only the key kept apart: a code from the channel key would change when that key rotates.
    accountCode: () => {
      const key = deps.settings()?.termKey

      return key ? accountCodeFor(key) : null
    },
    ...deps.data,
  })

  const app = new Hono<{ Variables: Vars }>()

  const refuse = async (
    c: Context<{ Variables: Vars }>,
    status: 400 | 401 | 403 | 409 | 429 | 503,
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

    if (!channel?.ok || !(await claimNonce(c.req.header(CHANNEL_HEADERS.nonce) ?? ''))) {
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
      const body = await readLimited(c.req.raw, MAX_BODY)

      if (!body || !bodyMatches(body, channel.bodyHash))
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
      if (signInLimit.hit(channel.clientIp ?? 'unknown', at.getTime()))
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
    // The page refreshing by itself is not the operator at work: it must not hold off the idle end.
    const decision = await authorize(
      channel.session,
      at,
      parsed.auto === true ? { touchSession: () => Promise.resolve() } : {},
    )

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
    const limited =
      general.hit(decision.operator.id, at.getTime()) ||
      (operation.limit === 'search' && searches.hit(decision.operator.id, at.getTime())) ||
      (operation.limit === 'read' && reads.hit(decision.operator.id, at.getTime()))

    if (limited) return refuse(c, 429, { ...base, ...who, reason: 'rate-limited' }, 'rate_limited')
    const correlationId = c.get('correlationId')
    const allowed = async (extra: Pick<GestaoAuditEntry, 'target' | 'termHmac'> = {}) => {
      try {
        // Only what the read found: no empty fields in the record.
        const found = {
          ...(extra.target ? { target: extra.target } : {}),
          ...(extra.termHmac ? { termHmac: extra.termHmac } : {}),
        }

        await record({ ...base, ...who, ...found, at, correlationId, outcome: 'allowed' })

        return true
      } catch (error) {
        logError('gestao.audit.unavailable', error)

        return false
      }
    }
    const unavailable = () => c.json({ error: { code: 'audit_unavailable' } }, 503)
    const input = {
      decision,
      token: channel.session ?? '',
      body: parsed,
      now: at,
      clientIp: channel.clientIp,
      origin: settings!.origin,
      record: (entry: Required<Pick<GestaoAuditEntry, 'action' | 'target' | 'outcome'>>) =>
        record({ ...who, ...entry, at, correlationId }).then(
          () => true,
          (error: unknown) => {
            logError('gestao.audit.unavailable', error)

            return false
          },
        ),
    }

    // A change is recorded before it runs; a read runs first, so the record can say what it was
    // about, and nothing it found leaves before the record is written.
    if (operation.recordFirst && !(await allowed())) return unavailable()
    const result = await operation.run(input)

    if (result.status === 400) {
      await refuse(c, 400, { ...base, ...who, reason: 'bad-request' }, 'bad_request')

      return c.json(result.body, 400)
    }
    if (result.status === 409 || result.status === 503) {
      const { target } = result
      const reason = (result.body as { error?: { code?: string } }).error?.code ?? 'refused'

      await refuse(c, result.status, { ...base, ...who, ...(target ? { target } : {}), reason }, '')

      return c.json(result.body, result.status)
    }
    if (
      !operation.recordFirst &&
      !(await allowed({ target: result.target, termHmac: result.termHmac }))
    )
      return unavailable()

    return c.json(result.body)
  })

  return { app, unsigned }
}
