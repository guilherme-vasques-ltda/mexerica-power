// A new Bot introduces itself as soon as it exists. On OpenCode with nothing but its own free
// default, no model is chosen yet and that turn would only fail: the introduction waits, still
// pending, and starts when its owner chooses a model (introduce-once-chosen.ts).
import { liveAttachment } from '@/lib/agent/db/shared'
import { withTimeout } from '../scheduled-gate/reads/failure'
import { runtimeModelCatalog } from '@/lib/claude-code-preview/runtime-models'
import { storedPick } from '@/lib/claude-code-preview/session-config-options'

import { isOpenCodeOwnModel } from '../opencode-default/own-model'

import type { AgentConversation } from '@/lib/agent/db'

const LIST_WAIT_MS = 3_000

/** Whether a Bot's first turn would be refused for want of a chosen model. */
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

  return isOpenCodeOwnModel(catalog?.controls?.modelId)
}
