import { randomUUID } from 'node:crypto'

import { digest, MAX_CONSENT_USES, transition, validConsent, validWait } from './ledger'
import { fromApp, ruleManagement } from './rules'
import { checkedTarget, statusInput, statusOnly, verifiedAuthority } from './target'
import { allows, requestKeyOf, startable, turnKeyOf } from './uses'

import type { Receipt } from './ledger'
import type { Authentication, RuleDeps } from './rules'
import type { ReadPlan } from './target'
import type { Turn } from './uses'

const WEEK = 7 * 86_400_000
const WAIT = 2 * 60_000
const RESERVATION = 60_000
const fallback = { kind: 'fallback' } as const
const denied = { kind: 'denied' } as const
const capability = 'plan-status-approval-v1' as const

type Deps<Proof> = RuleDeps & {
  now?: () => number
  current: (proof: Proof) => Promise<unknown>
  read: ReadPlan
}

function pending(row: Receipt, key: string, request: string, time: number) {
  return (
    row.scopeKey === key &&
    row.requestKey === request &&
    row.answer === undefined &&
    row.cancelledAt === undefined &&
    row.openedAt <= time &&
    time < row.waitUntil
  )
}

function safeBotName(name: string) {
  const normalized = name.normalize().trim()

  return /^[\p{L}\p{M}\p{N} ._()-]{1,60}$/u.test(normalized) ? normalized : undefined
}

export function planStatusApproval<Proof>(deps: Deps<Proof>) {
  const now = deps.now ?? Date.now
  const { ledger } = deps

  function endConsent(row: Receipt) {
    if (row.revokedAt !== undefined) return
    const { activeKey: _activeKey, ...consent } = row

    return { ...consent, revokedAt: now() }
  }

  async function live(proof: Proof) {
    if (deps.enabled !== true) return
    const authority = verifiedAuthority(await deps.current(proof))

    if (!authority) return
    const { args, call, botName } = authority
    const [plan, connections] = await Promise.all([
      deps.plan(authority, args.planId),
      deps.connections(authority),
    ])
    const scope = checkedTarget(authority, plan, connections)

    if (!scope) return

    return {
      scope,
      key: digest(Object.values(scope)),
      request: requestKeyOf(authority, call),
      turn: turnKeyOf(authority),
      botName: safeBotName(botName),
      revision: plan.revision,
    }
  }

  async function read(proof: Proof, raw: unknown, id: string) {
    if (!validWait(id)) return denied
    try {
      const input = statusInput.safeParse(raw)

      if (!input.success) return denied
      const current = await live(proof)

      if (input.data.planId !== current?.scope.planId) return denied
      const { scope, key, request } = current
      const started = await transition(ledger, id, (row) => {
        const time = now()

        if (!allows(row, key, request, time) || !startable(row, request, time)) return

        return {
          ...row,
          uses: [
            ...row.uses.filter((use) => use.key !== request),
            { key: request, startedAt: time, planRevision: current.revision },
          ],
        }
      })

      if (!started) return denied
      const plan = await deps.read(scope, scope.planId)
      const latest = await live(proof)

      if (
        latest?.key !== key ||
        latest.request !== request ||
        plan.id !== scope.planId ||
        plan.revision !== latest.revision ||
        plan.botId !== scope.botId ||
        plan.sessionId !== scope.sessionId
      )
        return denied
      const status = statusOnly(plan)
      const released = await transition(ledger, id, (row) => {
        const time = now()

        if (
          !allows(row, key, request, time) ||
          !row.uses.some(
            (use) =>
              use.key === request && use.startedAt !== undefined && use.releasedAt === undefined,
          )
        )
          return

        return {
          ...row,
          uses: row.uses.map((use) =>
            use.key === request
              ? { ...use, releasedAt: time, releasedRevision: plan.revision }
              : use,
          ),
        }
      })

      return released ? { kind: 'status' as const, allow: 'allow_once' as const, status } : denied
    } catch {
      return denied
    }
  }

  return {
    async offer(proof: Proof) {
      try {
        const current = await live(proof)

        if (!current) return fallback
        const { scope, key, request, botName } = current
        const time = now()
        const [standing] = await ledger.standing({ ...scope, now: time, scopeKey: key })

        if (standing && validConsent(standing, time) && standing.uses.length < MAX_CONSENT_USES)
          return { kind: 'reuse' as const, waitId: standing._id }
        const waitId = randomUUID()
        const inserted = await ledger.insert({
          _id: waitId,
          scopeKey: key,
          scope,
          requestKey: request,
          version: 0,
          openedAt: time,
          offeredRevision: current.revision,
          waitUntil: time + WAIT,
          deleteAt: new Date(time + WAIT + 2 * WEEK),
          uses: [],
        })

        return inserted
          ? {
              kind: 'ask' as const,
              capability,
              waitId,
              planRef: scope.planId.slice(-8),
              botName,
              waitUntil: time + WAIT,
              sevenDaysUntil: time + WEEK,
            }
          : denied
      } catch {
        return denied
      }
    },
    async decide(auth: Authentication, proof: Proof, id: string, answer: unknown) {
      if (
        !validWait(id) ||
        !fromApp(auth) ||
        (answer !== 'once' && answer !== 'sevenDays' && answer !== 'deny')
      )
        return false
      try {
        const current = await live(proof)

        if (current?.scope.teamId !== auth.teamId || current.scope.userId !== auth.userId)
          return false
        if (answer === 'sevenDays') {
          const waiting = await ledger.get(id)

          if (!waiting || !pending(waiting, current.key, current.request, now())) return false
          await ledger.clearInactive(current.key, now())
        }

        return await transition(ledger, id, (row) => {
          const time = now()

          if (!pending(row, current.key, current.request, time)) return

          return {
            ...row,
            answer,
            decidedAt: time,
            ...(answer === 'deny'
              ? {}
              : { expiresAt: answer === 'once' ? row.waitUntil : time + WEEK }),
            ...(answer === 'sevenDays' ? { activeKey: row.scopeKey } : {}),
          }
        })
      } catch {
        return false
      }
    },
    async cancel(proof: Proof, id: string) {
      if (!validWait(id)) return false
      try {
        const current = await live(proof)

        if (!current) return false

        return await transition(ledger, id, (row) => {
          const time = now()

          if (!pending(row, current.key, current.request, time)) return

          return { ...row, cancelledAt: time }
        })
      } catch {
        return false
      }
    },
    read,
    /** Holds one use of a standing consent for the call the permission bridge is about to allow. */
    async reserve(proof: Proof, id: string) {
      if (!validWait(id)) return false
      try {
        const current = await live(proof)

        if (!current) return false
        const { key, request, turn, revision } = current

        return await transition(ledger, id, (row) => {
          const time = now()

          if (
            row.answer !== 'sevenDays' ||
            !allows(row, key, request, time) ||
            row.uses.length >= MAX_CONSENT_USES ||
            row.uses.some((use) => use.key === request)
          )
            return

          return {
            ...row,
            uses: [
              ...row.uses,
              { key: request, turn, reservedUntil: time + RESERVATION, planRevision: revision },
            ],
          }
        })
      } catch {
        return false
      }
    },
    /**
     * Runs a call against the use reserved for it. A call nothing was reserved for keeps the
     * ordinary approval; one that hides its number while a use is held gets nothing, and the
     * consent that cannot be matched to its calls ends.
     */
    async execute(turn: Turn, call: string | undefined, proof: Proof, raw: unknown) {
      try {
        if (call === undefined) {
          const held = await ledger.reservedIn(turnKeyOf(turn), now())

          if (!held.length) return fallback
          await Promise.all(held.map(({ _id }) => transition(ledger, _id, endConsent)))

          return denied
        }
        const row = await ledger.byUse(requestKeyOf(turn, call))

        return row ? await read(proof, raw, row._id) : fallback
      } catch {
        return denied
      }
    },
    ...ruleManagement(deps, now),
  }
}
