import { agentConversations } from '@/lib/agent/db/shared'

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
