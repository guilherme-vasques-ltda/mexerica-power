import { agentConversations, getConversationBySessionId } from '@/lib/agent/db'
import { liveAttachment } from '@/lib/agent/db/shared'
import { logError } from '@/lib/observability'

import { compareModels } from './compare'
import { reportedModels } from './reported'

import type { HandedTurn, LastTurn, ModelSource, TurnEnding } from './contract'
import type { AgentConversation } from '@/lib/agent/db'
import type { TurnUsageReport } from '@/lib/claude-code-preview/preview-agent-update'

const MAX_MODELS = 8

/** Changes a person or agent made to the model or its Agent, not what a session reported. */
const REPICKS = new Set([
  'picker',
  'update_thread',
  'mcp_update',
  'runtime_move',
  'runtime_fallback',
])

type Turn = {
  sessionId: string
  teamId: string
  userId: string
  runtimeId?: string
  startedAt: Date
  skip?: boolean
  /** The turn's key, under which a continuation that takes it over finds it. */
  key?: string
}

/** Follows one turn and keeps how it ended, without ever holding or failing it. */
export function watchTurnExecution(turn: Turn, onUsage?: (report: TurnUsageReport) => void) {
  const models = new Set<string>()
  let configured = false
  let skipped = Boolean(turn.skip)

  return {
    usage: (report: TurnUsageReport) => {
      const reported = reportedModels(report.usage, report.quota)

      for (const model of reported.models) models.add(model)
      if (reported.source === 'configured' && (reported.models.length || reported.unconfirmed))
        configured = true
      onUsage?.(report)
    },
    /** What turned out not to be the work of the turn. */
    skip: () => {
      skipped = true
    },
    end: (ended: TurnEnding) => {
      if (skipped) return
      const source = configured ? 'configured' : 'responded'

      void recordLastTurn(turn, ended, listed(models), new Date(), source).catch(
        logRecordFailure(turn),
      )
    },
    /** The turn runs on elsewhere: whoever sees it end records it. */
    handOff: async () => {
      if (skipped || !turn.key) return
      await keepHandedTurn({ ...turn, key: turn.key }, [...models], configured).catch(
        logRecordFailure(turn),
      )
    },
  }
}

export const listed = (models: Iterable<string>) => {
  const list = [...models].slice(0, MAX_MODELS)

  return list.length ? list : null
}

export const logRecordFailure =
  (turn: { sessionId: string; teamId: string }) => (error: unknown) => {
    logError('agent.work_executor.record_failed', error, {
      session_id: turn.sessionId,
      team_id: turn.teamId,
    })
  }

async function keepHandedTurn(turn: Turn & { key: string }, models: string[], configured: boolean) {
  const handed: HandedTurn = {
    key: turn.key,
    startedAt: turn.startedAt,
    models,
    ...(turn.runtimeId ? { runtimeId: turn.runtimeId } : {}),
    ...(configured ? { configured: true as const } : {}),
  }

  await agentConversations().updateOne(
    { sessionId: turn.sessionId, teamId: turn.teamId, userId: turn.userId },
    { $set: { mexericaHandedTurn: handed } },
  )
}

/** A turn that started earlier never replaces the record of one that started later. */
export async function recordLastTurn(
  turn: Turn,
  ended: TurnEnding,
  models: string[] | null,
  at: Date,
  source: ModelSource = 'configured',
): Promise<void> {
  const conversation = await getConversationBySessionId(turn.sessionId)

  if (!conversation) return
  const record: LastTurn = {
    startedAt: turn.startedAt,
    at,
    ended,
    models,
    ...(models ? { modelSource: source } : {}),
    ...(turn.runtimeId ? { runtimeId: turn.runtimeId } : {}),
    ...(turn.runtimeId === conversation.runtimeId && conversation.runtimeLabel
      ? { runtimeLabel: conversation.runtimeLabel }
      : {}),
    ...againstRequest(conversation, models, turn.startedAt),
  }

  await agentConversations().updateOne(
    {
      sessionId: turn.sessionId,
      teamId: turn.teamId,
      userId: turn.userId,
      $or: [
        { mexericaLastTurn: { $exists: false } },
        { 'mexericaLastTurn.startedAt': { $lte: turn.startedAt } },
      ],
    },
    { $set: { mexericaLastTurn: record } },
  )
}

function againstRequest(
  conversation: AgentConversation,
  models: string[] | null,
  startedAt: Date,
): Pick<LastTurn, 'comparison' | 'repicked'> {
  const request = conversation.mexericaWorkRequest

  if (!request?.model || !models) return {}
  const asked = new Date(request.at)
  const repicked = conversation.settingsHistory?.some(
    (change) =>
      REPICKS.has(change.via) &&
      (change.model || change.runtime) &&
      new Date(change.at) > asked &&
      new Date(change.at) <= startedAt,
  )

  return {
    comparison: compareModels(
      request.model.value,
      models,
      liveAttachment(conversation)?.sessionConfig,
    ),
    ...(repicked ? { repicked: true as const } : {}),
  }
}
