// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { agentConversations } from '@/lib/agent/db/shared'
import { logError, logEvent } from '@/lib/observability'

import type { Collection } from 'mongodb'

import type { AgentConversation } from '@/lib/agent/db/shared'

/** The name people read for the guide Bot (MEP-400). */
export const GUIDE_BOT_NAME = 'Mexeriquinha'

/** Titles the guide Bot was created with before the rename, per template. */
const OLD_GUIDE_TITLES: ReadonlyArray<{ templateId: string; titles: readonly string[] }> = [
  { templateId: 'nuphos-guide', titles: ['Nubie', 'Nubie the First'] },
  { templateId: 'mexerica-guia', titles: ['Pomita'] },
]

type ConversationStore = Pick<Collection<AgentConversation>, 'updateMany'>

/**
 * One-time, idempotent rename: guide Bots already created under the old
 * name keep their conversation, templates and history — only the title
 * people read changes. Scoped to the guide template so a Bot someone
 * happened to name alike on their own is not touched.
 */
export async function renameGuideBots(
  conversations: ConversationStore = agentConversations(),
): Promise<number> {
  try {
    const result = await conversations.updateMany(
      {
        $or: OLD_GUIDE_TITLES.map(({ templateId, titles }) => ({
          'botTemplate.templateId': templateId,
          title: { $in: [...titles] },
        })),
      },
      { $set: { title: GUIDE_BOT_NAME } },
    )

    if (result.modifiedCount > 0)
      logEvent('info', 'mexerica.guide_bot_renamed', { count: result.modifiedCount })

    return result.modifiedCount
  } catch (error) {
    logError('mexerica.guide_bot_rename_failed', error)

    return 0
  }
}
