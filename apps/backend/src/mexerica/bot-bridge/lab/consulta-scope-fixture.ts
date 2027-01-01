// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isBergaOrigin } from '../../berga/dispatch-deps'

import type { AgentConversation } from '@/lib/agent/db/shared'

export type Scope = Readonly<{
  userId: string
  teamId: string
  projectId: string
  originId: string
  stepId: string
  recipientId: string
  linkId: string
  channel: string
  epoch: string
}>

export type FileRef = Readonly<{
  id: string
  version: string
  audience: string
  bytes: number
  operation: 'get'
  expiresAt: number
}>

export type Live = {
  scope: Scope
  origin: AgentConversation
  member: boolean
  insideBoundary: boolean
  authorizedRoom: boolean
  paused: boolean
  revoked: boolean
  linkExpiresAt: number
  stage: 'running' | 'done' | 'stopped' | 'review'
  file?: FileRef
}

const sameScope = (approved: Scope, current: Scope) =>
  Object.entries(approved).every(([key, value]) => current[key as keyof Scope] === value)

function originAllowed(scope: Scope, live: Live) {
  const { origin } = live

  return (
    live.member &&
    live.insideBoundary &&
    scope.userId === origin.userId &&
    scope.teamId === origin.teamId &&
    scope.originId === origin.sessionId &&
    isBergaOrigin(origin)
  )
}

export function scopeAvailable(scope: Scope, state: Live, now: number) {
  return (
    sameScope(scope, state.scope) &&
    originAllowed(scope, state) &&
    state.authorizedRoom &&
    !state.paused &&
    !state.revoked &&
    now < state.linkExpiresAt &&
    state.stage !== 'stopped'
  )
}
