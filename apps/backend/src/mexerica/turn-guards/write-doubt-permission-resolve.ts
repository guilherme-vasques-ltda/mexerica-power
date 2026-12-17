import { getConversationBySessionId } from '@/lib/agent/db'
import { logError } from '@/lib/observability'

import {
  discardUnstartedStep,
  findMatchingDoubt,
  isDatabaseDisconnectedError,
  markWaitingApproval,
  reconcileOrphanedOpenSteps,
  recordOpenWriteStep,
} from './write-doubt-store'

import type { ClassifiedToolCall } from './write-doubt-classify'
import type { WriteDoubtSettlement, WriteDoubtSummary } from './write-doubt-types'
import type { handleOpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-permission-bridge'

export type PermissionGuardInput = Parameters<typeof handleOpenAbPermissionRequest>[0] & {
  teamId?: string
  turnKey?: string
}

export type PermissionGuardDeps = {
  resolveTeamId?: (sessionId: string) => Promise<string | undefined>
  findDoubt?: (t: string, s: string, tool: string) => Promise<WriteDoubtSummary | null>
  reconcile?: (t: string, s: string, k: string) => Promise<number>
  markWaiting?: typeof markWaitingApproval
  recordOpen?: typeof recordOpenWriteStep
  discardUnstarted?: typeof discardUnstartedStep
  settleDoubt?: (
    t: string,
    s: string,
    id: string,
    st: WriteDoubtSettlement,
    u?: string,
  ) => Promise<boolean>
}

export const logGuardError = (label: string, err: unknown, sessionId: string) => {
  if (!isDatabaseDisconnectedError(err)) {
    logError(`mexerica.write_doubt.${label}`, err, { session_id: sessionId })
  }
}

function syntheticFailClosedDoubt(classified: ClassifiedToolCall): WriteDoubtSummary {
  const now = new Date()

  return {
    id: '',
    canonicalTool: classified.canonicalTool,
    displayName: classified.displayName,
    inputHash: 'fail-closed',
    argSummary: '',
    startedAt: now,
    doubtReason: 'error',
    doubtedAt: now,
  }
}

export async function resolveTeamAndDoubt(
  input: PermissionGuardInput,
  classified: ClassifiedToolCall,
  deps: PermissionGuardDeps,
): Promise<{ teamId?: string; doubt: WriteDoubtSummary | null }> {
  let teamId = input.teamId

  if (!teamId) {
    const lookup =
      deps.resolveTeamId ?? (async (id: string) => (await getConversationBySessionId(id))?.teamId)

    try {
      teamId = await lookup(input.conversationId)
    } catch (err) {
      logGuardError('team_lookup_failed', err, input.conversationId)

      return {
        teamId: undefined,
        doubt:
          !classified.isReadOnly && !isDatabaseDisconnectedError(err)
            ? syntheticFailClosedDoubt(classified)
            : null,
      }
    }
  }
  if (classified.isReadOnly || !teamId) return { teamId, doubt: null }
  if (input.turnKey) {
    const reconcile = deps.reconcile ?? ((t, s, k) => reconcileOrphanedOpenSteps(t, s, k))

    await reconcile(teamId, input.conversationId, input.turnKey).catch((err: unknown) => {
      logGuardError('reconcile_failed', err, input.conversationId)
    })
  }
  const findDoubt = deps.findDoubt ?? ((t, s, tool) => findMatchingDoubt(t, s, tool))

  try {
    return {
      teamId,
      doubt: await findDoubt(teamId, input.conversationId, classified.canonicalTool),
    }
  } catch (err) {
    logGuardError('lookup_failed', err, input.conversationId)

    return {
      teamId,
      doubt: isDatabaseDisconnectedError(err) ? null : syntheticFailClosedDoubt(classified),
    }
  }
}
