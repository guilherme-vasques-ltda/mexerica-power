// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'

import { config } from '@/config'

import type { PreviewWait } from '@/lib/claude-code-preview/decision-waiter'
import type { AuthVariables } from '@/middleware/auth'

const prefix = 'berga-read-'

export const readWaitId = () => prefix + randomUUID()

type Address = Pick<PreviewWait, 'userId' | 'sessionId' | 'waitId' | 'ref'>
type Owner = { teamId?: string; userId: string; sessionId: string }

function signature(team: string, wait: Address, accepted: boolean) {
  const secret = config.auth.jwtSecret

  if (!secret) return null

  return createHmac('sha256', secret)
    .update('mexerica-berga-read-click-v1')
    .update(JSON.stringify([team, wait.userId, wait.sessionId, wait.waitId, wait.ref, accepted]))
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
      !wait.waitId.startsWith(prefix) ||
      wait.userId !== userId ||
      wait.sessionId !== sessionId ||
      !wait.ref
    )
      return {}
    const readClick = signature(teamId, wait, accepted)

    return readClick ? { readClick } : {}
  }
}

export type AppClick = NonNullable<ReturnType<typeof appClick>>

export function verifiedClick(teamId: string, wait: Address, payload: Record<string, unknown>) {
  const { decision, readClick } = payload

  if (
    (decision !== 'approved' && decision !== 'rejected') ||
    typeof readClick !== 'string' ||
    payload.reason !== undefined ||
    payload.selectedOptionId !== undefined
  )
    return
  const expected = signature(teamId, wait, decision === 'approved')
  const actual = Buffer.from(readClick)

  if (expected?.length !== actual.length || !timingSafeEqual(Buffer.from(expected), actual)) return

  return decision === 'approved'
}
