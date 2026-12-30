import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { AppError } from '@/lib/errors'

import type { PreviewMcpClaims } from '@/lib/claude-code-preview/mcp-token'

type RoutineTurn = {
  sessionId: string
  teamId: string
  userId: string
  automationId?: string
  scheduledTriggerId?: string
  packageRoutineId?: string
}

export async function packageRoutineConnections(turn: RoutineTurn): Promise<string[] | undefined> {
  const id = turn.packageRoutineId ?? turn.automationId ?? turn.scheduledTriggerId

  if (!id || !ObjectId.isValid(id)) return
  const routine = await agentTriggers().findOne(
    {
      _id: new ObjectId(id),
      targetSessionId: turn.sessionId,
      teamId: turn.teamId,
      userId: turn.userId,
    },
    { projection: { packageConnections: 1 } },
  )

  return routine?.packageConnections
}

type RoutinePrincipal = Pick<PreviewMcpClaims, 'sid' | 'tid' | 'own' | 'tky'>

export async function activePackageRoutineScope(claims: RoutinePrincipal) {
  const current = await agentConversations().findOne(
    { sessionId: claims.sid, teamId: claims.tid, userId: claims.own },
    {
      projection: {
        'claudeCodePreviewContext.activePackageConnections': 1,
        'claudeCodePreviewContext.activeTurnKey': 1,
      },
    },
  )

  return current?.claudeCodePreviewContext
}

export function assertPackageRoutineCaller(
  claims: Pick<PreviewMcpClaims, 'tky' | 'routineConnections'>,
  scope?: { connections: string[]; turnKey?: string },
) {
  const granted = claims.routineConnections

  if (!scope && !granted) return
  if (
    scope &&
    granted &&
    scope.turnKey &&
    scope.turnKey === claims.tky &&
    scope.connections.length === granted.length &&
    scope.connections.every((provider) => granted.includes(provider))
  )
    return
  throw new AppError(
    403,
    'routine_connection_scope_invalid',
    'This turn cannot use these connections',
  )
}
