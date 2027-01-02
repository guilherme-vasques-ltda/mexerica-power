// A new Bot introduces itself as soon as it exists. On OpenCode with nothing but its own free
// default, no model is chosen yet and that turn would only fail. It takes one of the AI its person
// connected (first-model.ts); without any, the introduction waits, still pending, and starts when
// its owner chooses a model (introduce-once-chosen.ts).
import { getConversationBySessionId } from '@/lib/agent/db'
import { liveAttachment } from '@/lib/agent/db/shared'
import { withTimeout } from '../scheduled-gate/reads/failure'
import { runtimeModelCatalog } from '@/lib/claude-code-preview/runtime-models'
import { storedPick } from '@/lib/claude-code-preview/session-config-options'
import { logError } from '@/lib/observability'

import { keepFirstModel } from '../first-model/first-model'
import { isOpenCodeOwnModel } from '../opencode-default/own-model'

import type { AgentConversation } from '@/lib/agent/db'

const LIST_WAIT_MS = 3_000

/** Whether a Bot's first turn would be refused for want of a model, once one was looked for. */
export async function waitsForModel(bot: AgentConversation): Promise<boolean> {
  if (bot.agentRuntime !== 'opencode' || !bot.teamId || !bot.runtimeId) return false
  const attachment = liveAttachment(bot)
  const { model } = attachment ? storedPick(attachment) : (bot.initialSessionConfig ?? {})

  if (model && model !== 'default') return false
  // The person waits for this answer: a list that is slow to come starts the turn as before.
  const catalog = await withTimeout(
    runtimeModelCatalog(bot.teamId, bot.runtimeId, undefined, bot.userId),
    LIST_WAIT_MS,
  ).catch(() => undefined)

  if (!catalog || !isOpenCodeOwnModel(catalog.controls?.modelId)) return false

  return !(await keepFirstModel(bot, catalog.models))
}

/** A Bot just created: a model that could not be picked now is picked before its first turn. */
export async function startOnFirstModel(sessionId: string): Promise<void> {
  try {
    const bot = await getConversationBySessionId(sessionId)

    if (bot) await waitsForModel(bot)
  } catch (error) {
    logError('mexerica.first_model.keep_failed', error, { session_id: sessionId })
  }
}
