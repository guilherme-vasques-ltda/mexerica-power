import { ObjectId } from 'mongodb'

import { agentTriggers } from '@/lib/agent/trigger-db'
import { validRoutineConnections } from '@/lib/claude-code-preview/mcp-token-paths'
import { AppError } from '@/lib/errors'

import { mongoPackageStore } from './store'
import { readPackageRoutines } from './routine-checks'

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
    { _id: new ObjectId(id) },
    { projection: { packageConnections: 1, targetSessionId: 1, teamId: 1, userId: 1 } },
  )

  if (routine?.packageConnections === undefined) return
  if (
    !validRoutineConnections(routine.packageConnections) ||
    routine.targetSessionId !== turn.sessionId ||
    routine.teamId !== turn.teamId ||
    routine.userId !== turn.userId
  )
    throw new AppError(
      403,
      'routine_connection_scope_invalid',
      'This turn cannot use these connections',
    )

  return routine.packageConnections
}

/**
 * Whether this turn runs one of the routines the Agent's own package brought, as the server's record
 * of its creation proves: anyone who creates an automation may give it the same key.
 */
export async function broughtByPackage({
  sessionId: botId,
  teamId,
  userId: ownerId,
  automationId,
  scheduledTriggerId,
}: RoutineTurn): Promise<boolean> {
  const id = automationId ?? scheduledTriggerId

  if (!id || !ObjectId.isValid(id)) return false
  const owner = { botId, teamId, ownerId }
  const installed = await mongoPackageStore.read(owner)

  if (!installed) return false

  return (await readPackageRoutines(owner, installed)).some(
    (routine) => 'id' in routine && routine.id === id,
  )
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
