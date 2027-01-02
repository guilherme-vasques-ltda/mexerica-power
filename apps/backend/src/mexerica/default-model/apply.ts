import { reservedBotCapabilities } from '@/mexerica/reserved-bots/capabilities'
import { config } from '@/config'
import { keepFirstSessionPick } from '@/lib/agent/db/conversations-runtime'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { requireRuntimeInstance } from '@/lib/claude-code-preview/runtime-catalog'
import { logError } from '@/lib/observability'

import { fallbackModelsCapabilities } from '../ai-fallback/routes'
import { commandGuardCapabilities } from '../command-guard/capability'
import { ENGINE, engineCapabilities } from '../engine/report'
import { newBotPlacement } from '../engine/routes'
import { startOnFirstModel } from '../model-config/waits-for-model'
import { iosModelLimitCapabilities } from '../ios-model-limits/guard'
import { modelCatalogCapabilities } from '../model-catalog/routes'
import { botInterviewCapabilities } from '../bot-interview/capability'
import { instructionCompareCapabilities } from '../instruction-compare/capability'
import { instructionReviewCapabilities } from '../instruction-audit/capability'
import { instructionVersionsCapabilities } from '../instruction-versions/capability'
import { replyFailureCapabilities } from '../reply-failure/timeline'
import { resourceMonitorCapabilities } from '../resource-monitor/capability'
import { mcpCallAuditCapabilities } from '../mcp-call-audit/capabilities'
import { ownRequestCapabilities } from '../own-request/own-request'
import { publicBotsCapabilities } from '../public-bots'
import { turnUndoCapabilities } from '../turn-undo/meta'
import { usageSpikeCapabilities } from '../usage-spike/service'

import { defaultModelCapabilities } from './routes'

import { readTeamDefaultModel } from './store'

import type { TeamDefaultModel } from './store'
import type { OpenAbProvider } from '@/lib/claude-code-preview/runtime-provider'

/** The team's default, when its connection is one `userId` can place a Bot on. */
export async function usableDefaultModel(
  teamId: string,
  userId: string,
  read = readTeamDefaultModel,
  reach = requireRuntimeInstance,
): Promise<TeamDefaultModel | null> {
  const preset = await read(teamId).catch((error: unknown) => {
    logError('mexerica.default_model.read.error', error, { team_id: teamId })

    return null
  })

  if (!preset) return null

  return reach(teamId, preset.runtimeId, userId).then(
    () => preset,
    () => null,
  )
}

/** Where a Bot nobody placed goes: the default's connection, unless only the app may place one there. */
export const presetRuntime = (preset: TeamDefaultModel | null) =>
  preset && parseLocalRuntimeId(preset.runtimeId)?.provider !== ENGINE
    ? preset.runtimeId
    : undefined

/**
 * A new Bot on the default's connection starts with the default model, as if its maker had
 * picked it before the first message. A Bot elsewhere, or one already picked, is left alone.
 */
export async function keepDefaultModel(
  bot: { sessionId: string; teamId: string; userId: string; runtimeId?: string },
  preset: TeamDefaultModel | null,
  keep = keepFirstSessionPick,
) {
  if (!preset || bot.runtimeId !== preset.runtimeId) return
  await keep(
    bot.sessionId,
    bot.teamId,
    { model: preset.model },
    {
      actorId: bot.userId,
      via: 'new_chat',
    },
  ).catch((error: unknown) =>
    logError('mexerica.default_model.keep.error', error, { session_id: bot.sessionId }),
  )
}

/** What the Bots routes announce from Mexerica, so an app asks before it uses any of it. */
export const mexericaBotCapabilities = () => ({
  ...engineCapabilities(),
  ...replyFailureCapabilities(),
  ...defaultModelCapabilities(),
  ...modelCatalogCapabilities(),
  ...iosModelLimitCapabilities(),
  ...fallbackModelsCapabilities(),
  ...(config.mexericaIdleWarmCompaction ? { autoCompaction: 1 } : {}),
  // An app that only knows 1 keeps chats with defects since fixed, and takes 2 as no offer.
  ...(config.mexericaKeptChats ? { keptChats: 2 } : {}),
  ...usageSpikeCapabilities(),
  ...resourceMonitorCapabilities(),
  ...turnUndoCapabilities(),
  ...ownRequestCapabilities(),
  ...mcpCallAuditCapabilities(),
  ...commandGuardCapabilities(),
  ...reservedBotCapabilities(),
  ...instructionReviewCapabilities(),
  ...botInterviewCapabilities(),
  ...instructionCompareCapabilities(),
  ...instructionVersionsCapabilities(),
  ...publicBotsCapabilities(),
})

type Placement = Awaited<ReturnType<typeof newBotPlacement>>

/**
 * "+" on Bots with the team's default model: a Bot nobody placed goes to the default's
 * connection, and a Bot on that connection starts with the default model. One still without a
 * model starts on one of the AI its person connected.
 */
export async function newBotWithTeamDefault<T extends { sessionId: string }>(
  c: Parameters<typeof newBotPlacement>[0],
  teamId: string,
  requested: { agentRuntime?: OpenAbProvider; runtimeId?: string; runtimeLabel?: string },
  create: (placement: Placement) => Promise<T>,
): Promise<T> {
  const userId = c.get('userId')
  const preset = await usableDefaultModel(teamId, userId)
  const { agentRuntime, runtimeId, runtimeLabel } = requested
  const placement = await newBotPlacement(
    c,
    teamId,
    agentRuntime,
    runtimeId ?? (agentRuntime ? undefined : presetRuntime(preset)),
    runtimeLabel,
    preset,
  )
  const created = await create(placement)

  if (!('initialModel' in placement && placement.initialModel))
    await keepDefaultModel(
      { sessionId: created.sessionId, teamId, userId, runtimeId: placement.runtimeId },
      preset,
    )
  await startOnFirstModel(created.sessionId)

  return created
}
