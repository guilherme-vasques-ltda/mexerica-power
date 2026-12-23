// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'

import { config } from '@/config'

import type { PreviewWait } from '@/lib/claude-code-preview/decision-waiter'
import type { AuthVariables } from '@/middleware/auth'

const prefix = 'berga-read-'
const planPrefix = 'plan-status-'

export const readWaitId = () => prefix + randomUUID()
export const planWaitId = (id: string) => planPrefix + id

type Address = Pick<PreviewWait, 'userId' | 'sessionId' | 'waitId' | 'ref'>
type Owner = { teamId?: string; userId: string; sessionId: string }

function signature(team: string, wait: Address, accepted: boolean, duration?: 'sevenDays') {
  const secret = config.auth.jwtSecret

  if (!secret) return null

  return createHmac('sha256', secret)
    .update('mexerica-berga-read-click-v1')
    .update(
      JSON.stringify([
        ...[team, wait.userId, wait.sessionId, wait.waitId, wait.ref, accepted],
        ...(duration ? [duration] : []),
      ]),
    )
    .digest('base64url')
}

// The runtime holds the decision across replicas. Only the two authenticated
// app handlers can attest it. MCP, voice and automatic resolutions cannot.
export function appClick(
  auth: Pick<
    AuthVariables,
    'sessionId' | 'userId' | 'cliToken' | 'agentRun' | 'previewConversationOwnerUserId'
  >,
  owner?: Owner | null,
  duration?: 'sevenDays',
) {
  if (
    !auth.sessionId ||
    auth.cliToken ||
    auth.agentRun ||
    auth.previewConversationOwnerUserId ||
    !owner?.teamId ||
    owner.userId !== auth.userId
  )
    return
  const { teamId, userId, sessionId } = owner

  return (wait: PreviewWait, accepted: boolean) => {
    if (
      wait.kind !== 'agent-permission' ||
      !(wait.waitId.startsWith(prefix) || wait.waitId.startsWith(planPrefix)) ||
      wait.userId !== userId ||
      wait.sessionId !== sessionId ||
      !wait.ref
    )
      return {}
    const lasting = accepted && wait.waitId.startsWith(planPrefix) ? duration : undefined
    const readClick = signature(teamId, wait, accepted, lasting)

    return readClick ? { readClick, ...(lasting ? { duration: lasting } : {}) } : {}
  }
}

export type AppClick = NonNullable<ReturnType<typeof appClick>>

export function verifiedPlanClick(teamId: string, wait: Address, payload: Record<string, unknown>) {
  if (!wait.waitId.startsWith(planPrefix)) return
  const approved = verifiedClick(teamId, wait, payload)

  if (approved === undefined) return
  if (!approved) return 'deny' as const

  return payload.duration === 'sevenDays' ? ('sevenDays' as const) : ('once' as const)
}

export function verifiedClick(teamId: string, wait: Address, payload: Record<string, unknown>) {
  const { decision, readClick, duration } = payload

  if (
    (decision !== 'approved' && decision !== 'rejected') ||
    typeof readClick !== 'string' ||
    payload.reason !== undefined ||
    payload.selectedOptionId !== undefined ||
    (duration !== undefined && (duration !== 'sevenDays' || decision !== 'approved'))
  )
    return
  const expected = signature(teamId, wait, decision === 'approved', duration)
  const actual = Buffer.from(readClick)

  if (expected?.length !== actual.length || !timingSafeEqual(Buffer.from(expected), actual)) return

  return decision === 'approved'
}
