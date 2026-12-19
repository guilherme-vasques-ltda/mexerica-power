// The data behind approval cards: MCP presentation proofs, reviewed Gmail messages (MEP-805) and
// the reports a person sends to the Mexerica team from a card (MEP-991).
import { toReconcileDbError } from '../slack-decision-errors'
import { resolveRetryCollection } from '../slack-decision-retry-store'
import { runSerializedForSession } from '../slack-decision-sync'

import { GMAIL_REVIEW_DATA } from './gmail-review-data'
import { MCP_DISCOVERY_DATA } from './mcp-discovery-data'
import { sameTeam } from './sign-in-erasure'
import { SUPPORT_TICKET_DATA } from './support-ticket-data'

import type { TeamDataEntry } from './registry'

const MAX_ERASE_SESSION_PASSES = 3

/**
 * Erases Slack decision reconcile jobs serialized per affected `sessionId` using the same
 * `sess:<sessionId>` distributed lock as decision publishing so erasure never races with
 * an in-flight `publish_intent` or initial `chat.postMessage`.
 */
async function eraseReconcileJobsBySession(filter: Record<string, unknown>): Promise<void> {
  const resolved = resolveRetryCollection()

  if (!resolved) return
  const { col } = resolved
  const rawDeleteMany = col.deleteMany

  if (!rawDeleteMany) return
  const deleteMany = rawDeleteMany.bind(col)

  for (let pass = 0; pass < MAX_ERASE_SESSION_PASSES; pass += 1) {
    const jobs = await col.find(filter).toArray()
    const sessionIds = [
      ...new Set(
        jobs.map((job) => job.sessionId).filter((id) => typeof id === 'string' && id.length > 0),
      ),
    ].sort((a, b) => a.localeCompare(b))

    if (sessionIds.length === 0) break
    for (const sessionId of sessionIds) {
      await runSerializedForSession(sessionId, async (lease) => {
        if (!(await lease.verifyLease()) || lease.isLost()) {
          throw toReconcileDbError(
            `Lost session lock while erasing Slack decision jobs (${sessionId})`,
            new Error('lease_lost'),
          )
        }
        await deleteMany({ ...filter, sessionId })
      })
    }
  }
  await deleteMany({ ...filter, sessionId: { $in: ['', null] } })
}

export const eraseTeamSlackDecisionReconcileJobs = (teamId: string): Promise<void> =>
  eraseReconcileJobsBySession({
    $or: [{ teamId: sameTeam(teamId) }, { 'ref.teamId': sameTeam(teamId) }],
  })

export const eraseAccountSlackDecisionReconcileJobs = (userId: string): Promise<void> =>
  eraseReconcileJobsBySession({ ownerUserId: userId })

export const APPROVAL_DATA: TeamDataEntry[] = [
  ...MCP_DISCOVERY_DATA,
  ...GMAIL_REVIEW_DATA,
  ...SUPPORT_TICKET_DATA,
  {
    collection: 'mexerica_slack_decision_card_locks',
    holds: 'Short-lived distributed serialization leases for Slack decision card updates',
    exported: false,
    why: 'Ephemeral coordination lock between server replicas',
    expiresWithin: '1 minute',
  },
  {
    collection: 'mexerica_slack_decision_reconcile_jobs',
    holds: 'Short-lived durable retry jobs for Slack decision card reconciliation',
    exported: false,
    why: 'Ephemeral delivery retry outbox between server replicas',
    eraseTeam: eraseTeamSlackDecisionReconcileJobs,
    eraseAccount: eraseAccountSlackDecisionReconcileJobs,
    expiresWithin: '1 day',
  },
]
