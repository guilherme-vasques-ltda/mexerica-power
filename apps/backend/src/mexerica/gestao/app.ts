// The management area's private entry: a Hono app of its own, served on its own port and never
// mounted on the public API. Every request needs both Access proofs and a live grant, is limited
// per operator, and is recorded before anything is answered.
import { Hono } from 'hono'

import { logError } from '@/lib/observability'

import { recordGestaoEntry } from './audit'
import { authorizeGestao } from './authorize'
import { gestaoMe } from './contract'

import type { GestaoAuditEntry } from './audit'
import type { GestaoCapability } from './contract'
import type { GestaoAccessSettings } from '@/config/mexerica-gestao'
import type { Context } from 'hono'

/** Set by Access on every request it lets through to the entry: the service token's proof. */
export const SERVICE_PROOF_HEADER = 'Cf-Access-Jwt-Assertion'
/** Set by the panel's Worker: the operator's proof from the panel's own Access application. */
export const OPERATOR_PROOF_HEADER = 'X-Mexerica-Gestao-Operator'

type Operation = { action: string; capability: GestaoCapability }

/** The closed list of what the entry answers; anything else is a 404 before any check. */
const OPERATIONS: Record<string, Operation> = {
  'GET /v1/me': { action: 'me.read', capability: 'self.read' },
}

type Deps = {
  settings: () => GestaoAccessSettings | null
  authorize?: typeof authorizeGestao
  record?: typeof recordGestaoEntry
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
  const now = deps.now ?? (() => new Date())
  const perMinute = deps.perMinute ?? 120
  const windows = new Map<string, { start: number; count: number }>()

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
    c: Context,
    status: 401 | 403 | 404 | 429 | 503,
    entry: Omit<GestaoAuditEntry, 'at' | 'correlationId' | 'outcome'> | null,
    code: string,
  ) => {
    const correlationId = c.get('correlationId') as string

    if (entry)
      await record({ ...entry, at: now(), correlationId, outcome: 'refused' }).catch(
        (error: unknown) => {
          logError('gestao.audit.refusal_not_recorded', error)
        },
      )

    return c.json({ error: { code } }, status)
  }

  app.use('*', async (c, next) => {
    c.set('correlationId', crypto.randomUUID())
    await next()
    for (const [name, value] of Object.entries(NO_STORE)) c.header(name, value)
    c.header('X-Request-Id', c.get('correlationId'))
  })

  app.all('*', async (c) => {
    const operation = OPERATIONS[`${c.req.method} ${c.req.path}`]

    if (!operation) return refuse(c, 404, null, 'not_found')
    const decision = await authorize(
      {
        service: c.req.header(SERVICE_PROOF_HEADER),
        operator: c.req.header(OPERATOR_PROOF_HEADER),
      },
      deps.settings(),
    )
    const base = { action: operation.action }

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
    if (overLimit(decision.operator.id, now().getTime()))
      return refuse(c, 429, { ...base, ...who, reason: 'rate-limited' }, 'rate_limited')
    try {
      await record({
        ...base,
        ...who,
        at: now(),
        correlationId: c.get('correlationId'),
        outcome: 'allowed',
      })
    } catch (error) {
      logError('gestao.audit.unavailable', error)

      return c.json({ error: { code: 'audit_unavailable' } }, 503)
    }

    return c.json(gestaoMe(decision.operator))
  })

  return app
}
