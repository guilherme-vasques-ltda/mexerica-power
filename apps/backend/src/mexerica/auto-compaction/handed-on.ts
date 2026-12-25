// MEP-1981: a compaction the app sent is no message, and neither is what its agent writes after a
// restart or a lost connection handed the turn on.
import { agentConversations } from '@/lib/agent/db/shared'

import { isCompactionTurnKey } from './active-turn'

import type {
  ClaudeCodeAutonomousContext,
  ClaudeCodeAutonomousPermission,
  ClaudeCodeAutonomousUpdate,
} from '@/lib/claude-code-preview/autonomous-session-observer'
import type { OpenAbPermissionOutcome } from '@/lib/claude-code-preview/openab-acp-session'

type Turn = Pick<
  ClaudeCodeAutonomousContext,
  'conversationId' | 'teamId' | 'handedOffTurnKey' | 'handoffAdoptionId'
>

const unfinished = ({ conversationId, teamId, handedOffTurnKey }: Turn) => ({
  sessionId: conversationId,
  teamId,
  $or: [
    { 'claudeCodePreviewContext.activeTurnKey': handedOffTurnKey },
    {
      'claudeCodePreviewContext.activeTurnKey': { $exists: false },
      'claudeCodePreviewContext.handedOffTurnKey': handedOffTurnKey,
    },
  ],
})

/** Durable, as the replica that carries the turn on is not the one that sent it. */
export async function compactionUnfinished(turn: Turn): Promise<boolean> {
  return Boolean(await agentConversations().findOne(unfinished(turn), { projection: { _id: 1 } }))
}

export async function endHandedOnCompaction(turn: Turn): Promise<void> {
  const { handoffAdoptionId } = turn

  await agentConversations().updateOne(
    {
      $and: [
        unfinished(turn),
        {
          $or: [
            { 'claudeCodePreviewContext.handoffAdoptionId': { $exists: false } },
            ...(handoffAdoptionId
              ? [{ 'claudeCodePreviewContext.handoffAdoptionId': handoffAdoptionId }]
              : []),
          ],
        },
      ],
    },
    {
      $unset: {
        'claudeCodePreviewContext.activeTurnKey': '',
        'claudeCodePreviewContext.activeTurnCompaction': '',
        'claudeCodePreviewContext.handedOffTurnKey': '',
        'claudeCodePreviewContext.handoffAdoptionId': '',
        'claudeCodePreviewContext.handoffAdoptionExpiresAt': '',
      },
    },
  )
}

const live = { unfinished: compactionUnfinished, end: endHandedOnCompaction }

type AutonomousHandler = {
  update: (update: ClaudeCodeAutonomousUpdate) => void | Promise<void>
  permission: (permission: ClaudeCodeAutonomousPermission) => Promise<OpenAbPermissionOutcome>
}

/**
 * The session keeps the key of its last turn, so the key alone would also silence a reply the
 * agent starts long after its compaction: only one still on record is the compaction's own.
 */
export function withoutCompactionReplies(
  handler: AutonomousHandler,
  turns: typeof live = live,
): AutonomousHandler {
  return {
    update: async (update) => {
      if (!isCompactionTurnKey(update.handedOffTurnKey) || !(await turns.unfinished(update)))
        return await handler.update(update)
      const { kind } = update.update
      const lost = kind === 'interrupted' && update.update.reason === 'runtime_connection_lost'

      // A dropped connection ends nothing: the runtime may still compact, and is adopted again.
      if ((kind === 'complete' || kind === 'interrupted') && !lost) await turns.end(update)
    },
    permission: async (permission) =>
      isCompactionTurnKey(permission.handedOffTurnKey) && (await turns.unfinished(permission))
        ? { outcome: { outcome: 'cancelled' } }
        : await handler.permission(permission),
  }
}
