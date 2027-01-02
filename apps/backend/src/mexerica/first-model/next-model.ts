import { getConversationBySessionId } from '@/lib/agent/db'
import { updateConversationSettings } from '@/lib/agent/db/settings-history'
import { liveAttachment } from '@/lib/agent/db/shared'
import { userSetupFailure } from '@/lib/claude-code-preview/plain-failure'
import { runtimeModelCatalog } from '@/lib/claude-code-preview/runtime-models'
import { markMovedToAnotherModel, turnMade } from '@/lib/claude-code-preview/runtime-refusal'
import { storedPick } from '@/lib/claude-code-preview/session-config-options'
import { logError, logEvent } from '@/lib/observability'

import { firstModels } from './first-model'
import { sayModelChanged } from './say'

import type { AgentConversation } from '@/lib/agent/db'
import type { SettingsChange } from '@/lib/agent/db/settings-history'
import type { TurnOutput } from '@/lib/claude-code-preview/runtime-refusal'

/** One key refused everywhere is not about the model: after these the person sees why. */
const MAX_MODELS = 5
const OURS = new Set<SettingsChange['via']>(['first_model', 'model_closed'])

/** Google's free plan lists models it gives no requests at all: closed, not spent. */
const NO_ALLOWANCE = /\bquota\b[\s\S]*\blimit: 0\b/iu

/** Whether the provider does not serve the turn's model to this account, whichever agent asked. */
export function modelClosed(error: unknown): boolean {
  if (userSetupFailure(error) === 'model_unavailable') return true
  for (let cause = error; cause instanceof Error; cause = cause.cause)
    if (NO_ALLOWANCE.test(cause.message)) return true

  return false
}

/** The models tried so far, when the one in use is ours; none when a person or an agent chose it. */
export function triedModels(history: readonly SettingsChange[] = []): string[] {
  const picks = history.filter(({ model }) => model)
  const last = picks.at(-1)

  if (!last || !OURS.has(last.via)) return []

  return picks.flatMap(({ via, model }) => (OURS.has(via) && model?.to ? [model.to.value] : []))
}

/** OpenCode lists a model as `Provider / Model`; the chat names it as the picker does. */
export const modelName = (listed: string) => listed.split(' / ').at(-1) ?? listed

async function replaceModel(bot: AgentConversation & { teamId: string; runtimeId: string }) {
  const tried = triedModels(bot.settingsHistory)
  const attachment = liveAttachment(bot)
  const current = (attachment ? storedPick(attachment) : bot.initialSessionConfig)?.model

  if (!current || tried.at(-1) !== current || tried.length >= MAX_MODELS) return
  const { models } = await runtimeModelCatalog(bot.teamId, bot.runtimeId, undefined, bot.userId)
  const next = (await firstModels(models)).find(({ id }) => !tried.includes(id))

  if (!next) return
  const field = attachment ? 'claudeCodePreview.pendingSessionConfig' : 'initialSessionConfig'
  // A choice made meanwhile stands.
  const { matchedCount } = await updateConversationSettings(
    {
      sessionId: bot.sessionId,
      teamId: bot.teamId,
      settingsRevision: bot.settingsRevision ?? { $exists: false },
    },
    { $set: { [`${field}.model`]: next.id } },
    { actorId: 'system', via: 'model_closed' },
  )

  if (!matchedCount) return

  return {
    from: modelName(models.find(({ id }) => id === current)?.name ?? current),
    to: modelName(next.name),
  }
}

/**
 * After a provider refused the model Mexerica started an Agent on, before the turn made anything:
 * the Agent goes on to the next one, its chats say which, and the same message runs again. Never
 * throws; whatever fails here leaves the refusal as it is.
 */
export async function tryNextModel(
  error: unknown,
  made: TurnOutput,
  turn: { sessionId: string; teamId: string; channelIds?: readonly string[] },
): Promise<void> {
  if (!modelClosed(error) || turnMade(error, made)) return
  try {
    const bot = await getConversationBySessionId(turn.sessionId)

    if (bot?.agentRuntime !== 'opencode' || bot.teamId !== turn.teamId || !bot.runtimeId) return
    const changed = await replaceModel({ ...bot, teamId: bot.teamId, runtimeId: bot.runtimeId })

    if (!changed) return
    markMovedToAnotherModel(error)
    logEvent('info', 'mexerica.first_model.replaced', { session_id: bot.sessionId, ...changed })
    for (const channelId of new Set(turn.channelIds))
      await sayModelChanged(channelId, bot.sessionId, changed)
  } catch (failure) {
    logError('mexerica.first_model.replace_failed', failure, { session_id: turn.sessionId })
  }
}
