import { randomUUID } from 'node:crypto'

import { agentConversations } from '@/lib/agent/db/shared'

const KEY_PREFIX = 'compaction-'

/** Says in the key itself what the turn is: the key is all another replica gets of it. */
export const compactionTurnKey = () => `${KEY_PREFIX}${randomUUID()}`

export const isCompactionTurnKey = (key: string | undefined) => Boolean(key?.startsWith(KEY_PREFIX))

export async function beginCompactionTurn(
  sessionId: string,
  teamId: string,
  userId: string,
  turnKey: string,
) {
  const result = await agentConversations().updateOne(
    { sessionId, teamId, userId, archivedAt: { $exists: false } },
    [
      {
        $set: {
          claudeCodePreviewContext: {
            $mergeObjects: [
              {
                activeTurnKey: { $literal: turnKey },
                activeTurnCompaction: true,
                promptSuggestion: '$claudeCodePreviewContext.promptSuggestion',
                promptSuggestionTurn: '$claudeCodePreviewContext.promptSuggestionTurn',
                promptSuggestionId: '$claudeCodePreviewContext.promptSuggestionId',
              },
            ],
          },
          claudeCodePreviewGeneration: {
            $add: [{ $ifNull: ['$claudeCodePreviewGeneration', 0] }, 1],
          },
        },
      },
    ],
  )

  if (!result.matchedCount) throw new Error('Compaction conversation no longer available')
}
