import { Hono } from 'hono'

import { logError } from '@/lib/observability'

import { supportChatOn } from '../support-chat/switch'

import { recordGestaoEntry, wasRecorded } from './audit'
import { authorizeGestao } from './authorize'
import { operationBody } from './body'
import { accountCodeFor } from './connector-report'
import { CHANNEL_HEADERS, NonceMemory, verifyChannel } from './channel'
import { finishGestaoPasskey, requestGestaoCode, verifyGestaoCode } from './login'
import { claimNonce as claimSharedNonce, requiresWriteNonce } from './nonces'
import { operationScope } from './operation-scope'
import { createOperations, termHmacFor } from './operations'
import { NO_STORE } from './entry-headers'
import { createRefusal } from './refusal'
import { endGestaoSession } from './sessions'
import { createSignInSteps } from './sign-in'
import { signInLimiter } from './sign-in-limit'
import { WindowLimit } from './window-limit'

import type { GestaoAuditEntry } from './audit'
import type { Operation } from './operations'
import type { PastShared } from './sign-in-limit'
import type { GestaoEntrySettings } from '@/config/mexerica-gestao'
import type { Context } from 'hono'

type Deps = {
  settings: () => GestaoEntrySettings | null
  moderationOperator?: () => string | undefined
  publicationReview?: () => boolean
  peopleEnabled?: () => boolean
  pagesEnabled?: () => boolean
  authorize?: typeof authorizeGestao
  record?: typeof recordGestaoEntry
  endSession?: typeof endGestaoSession
  login?: {
    requestCode?: typeof requestGestaoCode
    verifyCode?: typeof verifyGestaoCode
    finishPasskey?: typeof finishGestaoPasskey
  }
  signInPerAddress?: number
  pastSharedLimit?: PastShared
  nonces?: NonceMemory
  claimNonce?: typeof claimSharedNonce
  now?: () => Date
  perMinute?: number
  searchesPer10Minutes?: number
  browsesPer10Minutes?: number
  readsPer10Minutes?: number
  /** Doubles for what the operations read. */
  data?: Omit<Parameters<typeof createOperations>[0], 'endSession' | 'termHmac' | 'accountCode'>
}

type Vars = { correlationId: string }

export function createGestaoApp(deps: Deps) {
  const authorize = deps.authorize ?? authorizeGestao
  const record = deps.record ?? recordGestaoEntry
  const endSession = deps.endSession ?? endGestaoSession
  const nonces = deps.nonces ?? new NonceMemory()
  const claimNonce = deps.claimNonce ?? claimSharedNonce
  const now = deps.now ?? (() => new Date())
  const general = new WindowLimit(deps.perMinute ?? 120, 60_000)
  const searches = new WindowLimit(deps.searchesPer10Minutes ?? 30, 10 * 60_000)
  const browses = new WindowLimit(deps.browsesPer10Minutes ?? 60, 10 * 60_000)
  const refreshes = new WindowLimit(60, 10 * 60_000)
  const reads = new WindowLimit(deps.readsPer10Minutes ?? 120, 10 * 60_000)
  const ticketWrites = new WindowLimit(60, 10 * 60_000)
  /** Requests turned away at the channel: counted here, never written to the database. */
  const unsigned = { count: 0 }
  const pastSignInLimit = signInLimiter(deps.signInPerAddress ?? 20, deps.pastSharedLimit)
  const signIn = createSignInSteps({
    requestCode: deps.login?.requestCode ?? requestGestaoCode,
    verifyCode: deps.login?.verifyCode ?? verifyGestaoCode,
    finishPasskey: deps.login?.finishPasskey ?? finishGestaoPasskey,
    endSession,
  })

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

  const refuse = createRefusal(record, now)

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
    const operator = deps.moderationOperator?.()
    const review = Boolean(operator && deps.publicationReview?.())
    const tickets = supportChatOn()
    const scope = operationScope(operator, review, tickets, deps)
    const candidate = exact ? operations[key] : undefined
    const operation = candidate && scope.includes(key, candidate) ? candidate : undefined
    const step = exact ? signIn[key] : undefined

    if (!operation && !step) return c.json({ error: { code: 'not_found' } }, 404)
    const nonce = c.req.header(CHANNEL_HEADERS.nonce) ?? ''

    if (operation?.capability === 'people.read' && (await claimNonce(nonce)) !== 'claimed')
      return c.json({ error: { code: 'not_found' } }, 404)
    const parsed = await operationBody(c.req.raw, channel.bodyHash)

    if (!parsed) return c.json({ error: { code: 'bad_request' } }, 400)
    const at = now()

    if (step) {
      if (await pastSignInLimit(channel.clientIp ?? 'unknown', at.getTime()))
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
    const requestedTarget =
      operation.action === 'stock.address.read' ? operation.target?.(parsed) : undefined
    const base = {
      action: operation.action,
      ...(requestedTarget ? { target: requestedTarget } : {}),
    }
    // The page refreshing by itself is not the operator at work: it must not hold off the idle end.
    const auto = operation.limit === 'browse' && parsed.auto === true && parsed.cursor === undefined
    const decision = await authorize(channel.session, at, {
      clientIp: channel.clientIp,
      ...(auto ? { touchSession: () => Promise.resolve() } : {}),
    })

    if (!decision.ok)
      return refuse(
        c,
        decision.status,
        { ...base, operatorId: null, role: null, reason: decision.reason },
        decision.status === 401 ? 'unauthorized' : 'forbidden',
      )
    const who = { operatorId: decision.operator.id, role: decision.operator.role }

    decision.capabilities = scope.capabilities(
      decision.capabilities,
      decision.operator.userId,
      decision.operator.role,
    )
    const scopeRefusal = scope.refusal(
      decision.operator.userId,
      decision.operator.role,
      operation.capability,
    )

    if (scopeRefusal)
      return refuse(
        c,
        scopeRefusal,
        { ...base, ...who, reason: 'capability' },
        scopeRefusal === 404 ? 'not_found' : 'forbidden',
      )
    if (!decision.capabilities.includes(operation.capability))
      return refuse(c, 403, { ...base, ...who, reason: 'capability' }, 'forbidden')
    if (requiresWriteNonce(operation.capability, tickets)) {
      const claim = await claimNonce(nonce)

      if (claim !== 'claimed') {
        const code = claim === 'repeated' ? 'request_repeated' : 'write_unavailable'

        return refuse(c, claim === 'repeated' ? 409 : 503, { ...base, ...who, reason: code }, code)
      }
    }
    const limited =
      general.hit(decision.operator.id, at.getTime()) ||
      (operation.limit === 'search' && searches.hit(decision.operator.id, at.getTime())) ||
      (operation.limit === 'browse' &&
        (auto ? refreshes : browses).hit(decision.operator.id, at.getTime())) ||
      (operation.limit === 'read' && reads.hit(decision.operator.id, at.getTime())) ||
      (operation.limit === 'ticket-write' && ticketWrites.hit(decision.operator.id, at.getTime()))

    if (limited) return refuse(c, 429, { ...base, ...who, reason: 'rate-limited' }, 'rate_limited')
    const correlationId = c.get('correlationId')
    const allowed = (extra: Pick<GestaoAuditEntry, 'target' | 'termHmac'> = {}) => {
      // Only what the read found: no empty fields in the record.
      const found = {
        ...(extra.target ? { target: extra.target } : {}),
        ...(extra.termHmac ? { termHmac: extra.termHmac } : {}),
      }

      return wasRecorded(
        record({ ...base, ...who, ...found, at, correlationId, outcome: 'allowed' }),
      )
    }
    const unavailable = () => c.json({ error: { code: 'audit_unavailable' } }, 503)
    const input: Parameters<Operation['run']>[0] = {
      decision,
      token: channel.session ?? '',
      body: parsed,
      now: at,
      clientIp: channel.clientIp,
      origin: settings!.origin,
      record: (entry) => wasRecorded(record({ ...who, ...entry, at, correlationId })),
    }

    // A change is recorded before it runs; a read runs first, so the record can say what it was
    // about, and nothing it found leaves before the record is written.
    if (operation.recordFirst && !(await allowed({ target: operation.target?.(parsed) })))
      return unavailable()
    const result = await operation.run(input)

    if (result.status === 400) {
      await refuse(c, 400, { ...base, ...who, reason: 'bad-request' }, 'bad_request')

      return c.json(result.body, 400)
    }
    if (result.status === 409 || result.status === 503) {
      const about = { ...base, ...who, ...(result.target ? { target: result.target } : {}) }
      const reason = (result.body as { error?: { code?: string } }).error?.code ?? 'refused'

      await refuse(c, result.status, { ...about, reason }, '')

      return c.json(result.body, result.status)
    }
    if (
      !operation.recordFirst &&
      !(await allowed({ target: result.target, termHmac: result.termHmac }))
    )
      // A change that ran is never answered as if nothing had: its own line was written before it.
      return result.changed
        ? c.json({ ...(result.body as object), recordIncomplete: true })
        : unavailable()

    return c.json(result.body, result.status ?? 200)
  })

  return { app, unsigned }
}
