import { keepFirstSessionPick } from '@/lib/agent/db/conversations-runtime'
import { updateConversationSettings } from '@/lib/agent/db/settings-history'
import { liveAttachment } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { ENGINE } from '@/mexerica/engine/report'

import { chatModelRefusal } from './plain-failure'
import { controlSessionConfig, runtimeCatalog } from './session-config'
import { catalogState } from './session-config-catalog'
import { choiceList, parseSessionConfigOptions, storedPick } from './session-config-options'
import { clearPendingSessionConfig, storeSessionConfig } from './session-config-record'
import { turnDefaults } from './session-context'

import type { OpenAbAcpClient } from './openab-acp-client'
import type { RuntimeDefaults } from './openab-acp-session'
import type { SessionConfigSelection, SessionConfigState } from './session-config-options'
import type { QueuedAttachment } from './session-config-record'
import type { TeamSession } from './team-openab-runtime'
import type { AgentConversation } from '@/lib/agent/db'
import type { SettingsChangeBy } from '@/lib/agent/db/settings-history'

/** Validate a conversation's picks for itself without writing its busy session. */
export async function ownSessionConfigUpdate(
  conversation: AgentConversation,
  pick: RuntimeDefaults,
  viewerUserId?: string,
): Promise<{
  initialSessionConfig?: RuntimeDefaults
  pendingSessionConfig?: RuntimeDefaults
}> {
  if (!pick.model && !pick.effort && !pick.fast) return {}
  const attachment = liveAttachment(conversation)
  const stored = attachment
    ? storedPick(attachment, conversation.agentRuntime)
    : (conversation.initialSessionConfig ?? {})
  const { status, options, kept } = await catalogState(
    { ...stored, ...pick },
    runtimeCatalog(conversation, viewerUserId),
    !attachment && Boolean(conversation.runtimeMigration),
  )

  if (status === 'offline')
    throw new AppError(409, 'runtime_unavailable', 'The conversation’s agent is unavailable.')

  for (const configId of ['model', 'effort', 'fast'] as const) {
    const value = pick[configId]

    if (value === undefined) continue
    const option = options.find((entry) => entry.id === configId)

    if (option?.currentValue === value) continue
    const choices = option?.options ?? []

    throw new Error(
      `${configId} "${value}" is not offered by this conversation's agent. Choose one of: ${
        choiceList(choices) || 'none'
      }.`,
    )
  }

  return attachment ? { pendingSessionConfig: pick } : { initialSessionConfig: kept }
}

/**
 * A conversation picks its own model, effort or fast mode. The reply in progress keeps
 * its settings: a running session takes the pick before its next prompt, and an unstarted
 * one starts with it.
 */
export async function queueOwnSessionConfig(
  conversation: AgentConversation,
  pick: RuntimeDefaults,
  by: SettingsChangeBy,
): Promise<RuntimeDefaults> {
  const viewerUserId = by.actorId
  const { initialSessionConfig, pendingSessionConfig } = await ownSessionConfigUpdate(
    conversation,
    pick,
    viewerUserId,
  )
  const pending = Object.entries(pendingSessionConfig ?? {}).map(([key, value]) => [
    `claudeCodePreview.pendingSessionConfig.${key}`,
    value,
  ])

  // Either way the chip shows the pick at once, so it is recorded now.
  if (initialSessionConfig)
    await keepFirstSessionPick(
      conversation.sessionId,
      conversation.teamId,
      initialSessionConfig,
      by,
    )
  else
    await updateConversationSettings(
      { sessionId: conversation.sessionId, teamId: conversation.teamId },
      { $set: Object.fromEntries(pending) },
      by,
    )

  return (
    initialSessionConfig ?? { ...storedPick(liveAttachment(conversation) ?? undefined), ...pick }
  )
}

/** The turn's model settings, once the picks the conversation queued for it are confirmed. */
export async function pendingTurnDefaults(
  client: Pick<OpenAbAcpClient, 'getSessionConfigOptions' | 'setSessionConfigOption'>,
  session: TeamSession,
  attachment: QueuedAttachment | null,
): Promise<RuntimeDefaults | undefined> {
  return turnDefaults(
    session,
    attachment?.pendingSessionConfig
      ? await applyPendingSessionConfig(
          client,
          session.conversationId,
          session.teamId,
          attachment,
          {
            actorId: session.conversationOwnerUserId ?? session.userId,
            agentSessionId: session.conversationId,
            via: 'update_thread',
          },
          session.endpoint.provider === ENGINE,
        )
      : attachment,
  )
}

type ConfigClient = Pick<OpenAbAcpClient, 'getSessionConfigOptions' | 'setSessionConfigOption'>

async function confirmPending(
  client: ConfigClient,
  sessionId: string,
  selection: SessionConfigSelection,
  embedded: boolean,
) {
  try {
    return (await controlSessionConfig(client, sessionId, selection)).options
  } catch (error) {
    const incompatible = chatModelRefusal(error)

    if (incompatible) throw incompatible
    if (
      !embedded ||
      selection.configId !== 'model' ||
      !(error instanceof AppError) ||
      error.code !== 'invalid_runtime_config'
    )
      throw error
    try {
      const result = await client.setSessionConfigOption(sessionId, 'model', selection.value)

      return parseSessionConfigOptions(result.configOptions)
    } catch (refusal) {
      throw chatModelRefusal(refusal) ?? error
    }
  }
}

/** Answers meaning a queued pick cannot apply as it stands (session-config.ts). */
const DROPPED_PICK_CODES = new Set(['invalid_runtime_config', 'runtime_config_rejected'])

const sessionDormant = (error: unknown) =>
  error instanceof AppError &&
  error.code === 'runtime_config_unavailable' &&
  (error.details as { status?: unknown } | undefined)?.status === 'dormant'

/** Confirm queued settings before a prompt: model first, then that model's effort. */
export async function applyPendingSessionConfig(
  client: ConfigClient,
  conversationId: string,
  teamId: string | undefined,
  attachment: QueuedAttachment,
  by: SettingsChangeBy,
  embedded = false,
): Promise<QueuedAttachment> {
  let current = attachment

  for (const configId of ['model', 'effort', 'fast'] as const) {
    const value = current.pendingSessionConfig?.[configId]

    if (value === undefined) continue
    let options: SessionConfigState['options']

    try {
      options = await confirmPending(client, current.openabSessionId, { configId, value }, embedded)
    } catch (error) {
      // Not running: it opens on this prompt with the pick among its settings, and confirms it later.
      if (sessionDormant(error)) return current
      if (!(error instanceof AppError) || !DROPPED_PICK_CODES.has(error.code)) throw error
      // The agent no longer offers this pick, or turned it down. Drop it so later prompts
      // run on the last confirmed settings instead of failing every turn. Logged, not retried.
      logError('agent.session.pending_config_rejected', error, {
        session_id: conversationId,
        config_id: configId,
      })
      current = await clearPendingSessionConfig(conversationId, teamId, current, configId, by)
      continue
    }

    await storeSessionConfig(conversationId, teamId, current.openabSessionId, options, by)
    current = await clearPendingSessionConfig(conversationId, teamId, current, configId, by)
    current = { ...current, sessionConfig: options }
  }

  return current
}
