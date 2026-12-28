import { createHmac, hkdfSync } from 'node:crypto'

import { ticketOperations } from '../support-chat/operations'
import { supportChatOn } from '../support-chat/switch'

import { decodeCursor, findGestaoAccount, listGestaoAccounts } from './accounts'
import { connectorReport, REPORT_DAYS } from './connector-report'
import { gestaoMe } from './contract'
import { cachedGestaoOverview } from './overview'
import { accessOf } from './access'
import { readGestaoAudit } from './audit-read'
import { peopleOperations } from './people-operations'
import { personActionOperations } from './person-actions'
import { accountProfile, isRecordId, teamProfile } from './profiles'
import { stockOperations } from './stock'
import { moderationOperations } from './moderation'
import { publicationReviewOperations } from './publication-review'
import { usageOf } from './usage'

import type { GestaoAuditEntry, GestaoAuditTarget } from './audit'
import type { GestaoDecision } from './authorize'
import type { GestaoCapability } from './contract'
import type { PeopleReads } from './people-operations'
import type { PersonActionDeps } from './person-actions'
import type { endGestaoSession } from './sessions'
import type { StockDeps } from './stock'

type Allowed = Extract<GestaoDecision, { ok: true }>

export type OperationResult = {
  status?: 200 | 400 | 404 | 409 | 503
  body: unknown
  /** What the access record keeps about it, besides who and what. */
  target?: GestaoAuditTarget
  termHmac?: string
  /** Something was changed, whatever happens to the answer from here on. */
  changed?: true
}

export type Operation = {
  action: string
  capability: GestaoCapability
  /** A limit of its own per operator, on top of the general one: searches, people, or reads by id. */
  limit?: 'search' | 'browse' | 'read' | 'ticket-write'
  /** Written to the access record before it runs, because it changes something. */
  recordFirst?: true
  /** What a change is about, read from the request so the record written first can say it. */
  target?: (body: Record<string, unknown>) => GestaoAuditTarget | undefined
  run: (input: {
    decision: Allowed
    token: string
    body: Record<string, unknown>
    now: Date
    clientIp?: string
    /** The panel's own address, which a passkey answer must be signed for. */
    origin: string
    /** One more line on the access record, for a change; false when it could not be written. */
    record: (
      entry: Required<Pick<GestaoAuditEntry, 'action' | 'target' | 'outcome'>>,
    ) => Promise<boolean>
  }) => Promise<OperationResult>
}

const BAD = (code: string): OperationResult => ({ status: 400, body: { error: { code } } })

/** An account or a team named by its id; null when the body names neither. */
function subjectOf(body: Record<string, unknown>): { kind: 'account' | 'team'; id: string } | null {
  const kind = body.kind === 'account' ? 'account' : body.kind === 'team' ? 'team' : null

  return kind && isRecordId(body.id) ? { kind, id: body.id } : null
}

function date(value: unknown): Date | undefined | null {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T[\d:.]+Z)?$/.test(value)) return null
  const at = new Date(value)

  // A day that does not exist (31 February) rolls over in Date: refuse it instead.
  return Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== value.slice(0, 10)
    ? null
    : at
}

/** Searches are recorded by an HMAC of the term: the same term can be followed, never read. */
export function termHmacFor(channelKey: Buffer) {
  const key = Buffer.from(hkdfSync('sha256', channelKey, '', 'gestao-audit-term', 32))

  return (term: string) => createHmac('sha256', key).update(term.trim().toLowerCase()).digest('hex')
}

export function createOperations(deps: {
  endSession: typeof endGestaoSession
  termHmac: (term: string) => string
  /** Turns an account into its code in the connector report; null while there is no key for it. */
  accountCode?: () => ((userId: string) => string) | null
  connectors?: typeof connectorReport
  overview?: typeof cachedGestaoOverview
  list?: typeof listGestaoAccounts
  find?: typeof findGestaoAccount
  account?: typeof accountProfile
  team?: typeof teamProfile
  usage?: typeof usageOf
  access?: typeof accessOf
  audit?: typeof readGestaoAudit
  people?: PeopleReads
  personActions?: PersonActionDeps
  stock?: StockDeps
  tickets?: ReturnType<typeof ticketOperations>
}): Record<string, Operation> {
  const overview = deps.overview ?? cachedGestaoOverview
  const list = deps.list ?? listGestaoAccounts
  const find = deps.find ?? findGestaoAccount
  const account = deps.account ?? accountProfile
  const team = deps.team ?? teamProfile
  const usage = deps.usage ?? usageOf
  const access = deps.access ?? accessOf
  const audit = deps.audit ?? readGestaoAudit
  const connectors = deps.connectors ?? connectorReport

  return {
    ...peopleOperations(deps.termHmac, deps.people),
    ...personActionOperations(deps.personActions),
    ...stockOperations(deps.stock),
    ...moderationOperations(),
    ...publicationReviewOperations(),
    ...(deps.tickets ?? ticketOperations()),
    'GET /v1/me': {
      action: 'me.read',
      capability: 'self.read',
      run: ({ decision }) =>
        Promise.resolve({
          body: {
            ...gestaoMe(decision.operator),
            capabilities: supportChatOn()
              ? decision.capabilities
              : decision.capabilities.filter((capability) => !capability.startsWith('tickets.')),
          },
        }),
    },
    'POST /v1/session/logout': {
      action: 'session.end',
      capability: 'self.read',
      recordFirst: true,
      run: async ({ token, now }) => ({ body: { ended: await deps.endSession(token, now) } }),
    },
    'GET /v1/overview': {
      action: 'overview.read',
      capability: 'overview.read',
      run: async ({ now }) => ({ body: await overview(now) }),
    },
    'POST /v1/accounts/list': {
      action: 'accounts.list',
      capability: 'accounts.search',
      limit: 'search',
      run: async ({ body, now }) => {
        const limit = body.limit ?? 50
        const cursor = body.cursor ?? undefined
        const createdFrom = date(body.createdFrom)
        const createdTo = date(body.createdTo)

        if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 100)
          return BAD('invalid_limit')
        if (cursor !== undefined && typeof cursor !== 'string') return BAD('invalid_cursor')
        try {
          decodeCursor(cursor)
        } catch {
          return BAD('invalid_cursor')
        }
        if (createdFrom === null || createdTo === null) return BAD('invalid_filter')
        if (createdFrom && createdTo && createdFrom >= createdTo) return BAD('invalid_filter')

        return { body: await list({ filter: { createdFrom, createdTo }, limit, cursor }, now) }
      },
    },
    'POST /v1/accounts/find': {
      action: 'accounts.find',
      capability: 'accounts.search',
      limit: 'search',
      run: async ({ body, now }) => {
        const term =
          typeof body.email === 'string' ? body.email : typeof body.id === 'string' ? body.id : ''

        if (!term.trim() || term.length > 254) return BAD('invalid_term')
        const by = typeof body.email === 'string' ? { email: term } : { id: term }
        const account = await find(by, now)

        return {
          body: { account },
          termHmac: deps.termHmac(term),
          ...(account ? { target: { kind: 'account' as const, id: account.id } } : {}),
        }
      },
    },
    'POST /v1/accounts/read': {
      action: 'accounts.read',
      capability: 'accounts.read',
      limit: 'read',
      run: async ({ body, now }) => {
        if (!isRecordId(body.id)) return BAD('invalid_id')

        return {
          body: { account: await account(body.id, now) },
          target: { kind: 'account', id: body.id },
        }
      },
    },
    'POST /v1/teams/read': {
      action: 'teams.read',
      capability: 'teams.read',
      limit: 'read',
      run: async ({ body }) => {
        if (!isRecordId(body.id)) return BAD('invalid_id')

        return { body: { team: await team(body.id) }, target: { kind: 'team', id: body.id } }
      },
    },
    'POST /v1/usage/read': {
      action: 'usage.read',
      capability: 'usage.read',
      limit: 'read',
      run: async ({ body, now }) => {
        const subject = subjectOf(body)

        if (!subject) return BAD('invalid_subject')

        return { body: await usage(subject, now), target: subject }
      },
    },
    'POST /v1/connectors/read': {
      action: 'connectors.read',
      capability: 'connectors.read',
      limit: 'read',
      run: async ({ body, now }) => {
        const days = REPORT_DAYS.find((option) => option === (body.days ?? 30))

        if (!days) return BAD('invalid_period')

        return { body: await connectors(days, now, deps.accountCode?.() ?? null) }
      },
    },
    'POST /v1/access/read': {
      action: 'access.read',
      capability: 'sessions.read',
      limit: 'read',
      run: async ({ body, now }) => {
        const subject = subjectOf(body)

        if (!subject) return BAD('invalid_subject')

        return { body: await access(subject, now), target: subject }
      },
    },
    'POST /v1/audit/read': {
      action: 'audit.read',
      capability: 'audit.read',
      run: async ({ body }) => {
        const limit = body.limit ?? 50
        const from = date(body.from)
        const to = date(body.to)
        const text = (value: unknown) =>
          value === undefined
            ? undefined
            : typeof value === 'string' && value.length <= 80
              ? value
              : null
        const operatorId = text(body.operatorId)
        const action = text(body.action)
        const outcome =
          body.outcome === undefined
            ? undefined
            : typeof body.outcome === 'string' &&
                ['allowed', 'refused', 'failed'].includes(body.outcome)
              ? (body.outcome as 'allowed' | 'refused' | 'failed')
              : null
        const kinds = ['account', 'team', 'operator', 'ticket'] as const
        const kind = kinds.find((k) => k === body.targetKind)
        const target =
          body.targetKind === undefined && body.targetId === undefined
            ? undefined
            : kind && isRecordId(body.targetId)
              ? { kind, id: body.targetId }
              : null
        const before =
          body.before === undefined ? undefined : isRecordId(body.before) ? body.before : null

        if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 100)
          return BAD('invalid_limit')
        if ([from, to, operatorId, action, outcome, target, before].includes(null))
          return BAD('invalid_filter')
        if (from && to && from >= to) return BAD('invalid_filter')

        return {
          body: await audit({
            filter: {
              operatorId: operatorId ?? undefined,
              action: action ?? undefined,
              outcome: outcome ?? undefined,
              target: target ?? undefined,
              from: from ?? undefined,
              to: to ?? undefined,
            },
            limit,
            before: before ?? undefined,
          }),
        }
      },
    },
  }
}
