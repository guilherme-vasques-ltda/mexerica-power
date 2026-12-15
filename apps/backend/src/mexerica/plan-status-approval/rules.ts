import { digest, transition, validConsent, validWait } from './ledger'
import { checkedTarget } from './target'

import type { Ledger, Receipt } from './ledger'
import type { ReadConnections, ReadPlan } from './target'

export type Authentication = {
  teamId: string
  userId: string
  sessionId?: string
  cliToken?: unknown
  agentRun?: unknown
  previewConversationOwnerUserId?: unknown
}
type Owner = Pick<Authentication, 'teamId' | 'userId'>
type Management = { ownerRevision: string; policyRevision: string }

export type RuleDeps = {
  enabled?: boolean
  ledger: Ledger
  plan: ReadPlan
  connections: ReadConnections
  manages: (owner: Owner, botId: string) => Promise<Management | undefined>
}

export function fromApp(auth: Authentication) {
  return Boolean(
    auth.sessionId && !auth.cliToken && !auth.agentRun && !auth.previewConversationOwnerUserId,
  )
}

export function ruleManagement(deps: RuleDeps, now: () => number) {
  const { ledger } = deps

  async function visibleRule(row: Receipt, management: Management) {
    if (row.expiresAt === undefined || !validConsent(row, now())) return
    const scope = row.scope

    try {
      const target = checkedTarget(
        { ...scope, ...management, args: { planId: scope.planId } },
        await deps.plan(scope, scope.planId),
        await deps.connections(scope),
      )

      if (target && digest(Object.values(target)) === row.scopeKey && validConsent(row, now()))
        return { id: row._id, planRef: scope.planId.slice(-8), expiresAt: row.expiresAt }
    } catch {
      return
    }
  }

  return {
    async list(auth: Authentication, botId: string) {
      if (deps.enabled !== true || !fromApp(auth)) return []
      try {
        const management = await deps.manages(auth, botId)

        if (!management) return []
        const { teamId, userId } = auth
        const rows = await ledger.standing({ teamId, userId, botId, now: now() })
        const result = await Promise.all(rows.map((row) => visibleRule(row, management)))

        return result.flatMap((row) => (row ? [row] : []))
      } catch {
        return []
      }
    },
    async revoke(auth: Authentication, botId: string, id: string) {
      if (!validWait(id) || deps.enabled !== true || !fromApp(auth)) return false
      try {
        if (!(await deps.manages(auth, botId))) return false

        return await transition(ledger, id, (row) => {
          if (
            row.scope.teamId !== auth.teamId ||
            row.scope.userId !== auth.userId ||
            row.scope.botId !== botId ||
            row.answer !== 'sevenDays' ||
            row.revokedAt !== undefined
          )
            return

          const { activeKey: _activeKey, ...consent } = row

          return { ...consent, revokedAt: now() }
        })
      } catch {
        return false
      }
    },
  }
}
