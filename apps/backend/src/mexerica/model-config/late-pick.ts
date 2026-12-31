// A pick made while the conversation's first session opens, as during a new Bot's introduction.
// The session cannot take it yet, so it waits with the session and applies before the next prompt.
import { getConversationBySessionId } from '@/lib/agent/db'
import { liveAttachment } from '@/lib/agent/db/shared'
import { queueOwnSessionConfig } from '@/lib/claude-code-preview/own-session-config'
import {
  conversationSessionConfig,
  runtimeCatalog,
  sessionConfigView,
} from '@/lib/claude-code-preview/session-config'
import { displayedPick, storedPick } from '@/lib/claude-code-preview/session-config-options'
import { AppError } from '@/lib/errors'

import type { AgentConversation } from '@/lib/agent/db'
import type { SettingsChangeBy } from '@/lib/agent/db/settings-history'
import type { RuntimeDefaults } from '@/lib/claude-code-preview/openab-acp-session'
import type {
  SessionConfigSelection,
  SessionConfigState,
} from '@/lib/claude-code-preview/session-config-options'

const KINDS = ['model', 'effort', 'fast']

/** Sets a person's pick, or keeps it for the next prompt when the session cannot take it now. */
export async function pickSessionConfig(
  conversation: AgentConversation,
  selection: SessionConfigSelection,
  by: SettingsChangeBy & { actorId: string },
): Promise<SessionConfigState> {
  const kind = selection.configId as keyof RuntimeDefaults
  let state: SessionConfigState | undefined

  try {
    state = await conversationSessionConfig(conversation, selection, by.actorId, by)
    // Saved for a session that had not opened: one that opened meanwhile started without it.
    if (liveAttachment(conversation) || !KINDS.includes(kind)) return state
  } catch (error) {
    if (
      !(error instanceof AppError) ||
      error.code !== 'runtime_config_unavailable' ||
      !KINDS.includes(kind)
    )
      throw error
  }
  const current = await getConversationBySessionId(conversation.sessionId)
  const attachment = current && liveAttachment(current)

  if (state && (!attachment || storedPick(attachment)[kind] === selection.value)) return state
  if (!current || !attachment)
    throw new AppError(409, 'runtime_unavailable', 'The conversation’s agent is unavailable.')
  const pick = { [kind]: selection.value }

  await queueOwnSessionConfig(current, pick, by)

  return await sessionConfigView(
    { ...displayedPick(attachment, current.agentRuntime), ...pick },
    runtimeCatalog(current, by.actorId),
  )
}
