import { agentConversations, getConversationBySessionId } from '@/lib/agent/db'
import { liveAttachment } from '@/lib/agent/db/shared'
import { logError } from '@/lib/observability'

import { compareModels } from './compare'
import { reportedModels } from './reported'

import type { LastTurn, ModelSource, TurnEnding } from './contract'
import type { AgentConversation } from '@/lib/agent/db'
import type { TurnUsageReport } from '@/lib/claude-code-preview/preview-agent-update'

const MAX_MODELS = 8

/** Changes a person or agent made to the model or its Agent, not what a session reported. */
const REPICKS = ['picker', 'update_thread', 'mcp_update', 'runtime_move', 'runtime_fallback']

type Turn = {
  sessionId: string
  teamId: string
  userId: string
  runtimeId?: string
  startedAt: Date
  skip?: boolean
}

/** Follows one turn and keeps how it ended, without ever holding or failing it. */
export function watchTurnExecution(
  turn: Turn,
  onUsage?: (report: TurnUsageReport) => void,
): { usage: (report: TurnUsageReport) => void; end: (ended: TurnEnding) => void } {
  const models = new Set<string>()
  let configured = false

  return {
    usage: (report) => {
      const reported = reportedModels(report.usage, report.quota)

      for (const model of reported.models) models.add(model)
      if (reported.models.length && reported.source === 'configured') configured = true
      onUsage?.(report)
    },
    end: (ended) => {
      if (turn.skip) return
      const reported = models.size ? [...models].slice(0, MAX_MODELS) : null

      const source = configured ? 'configured' : 'responded'

      void recordLastTurn(turn, ended, reported, new Date(), source).catch((error: unknown) => {
        logError('agent.work_executor.record_failed', error, {
          session_id: turn.sessionId,
          team_id: turn.teamId,
        })
      })
    },
  }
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
      REPICKS.includes(change.via) &&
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
