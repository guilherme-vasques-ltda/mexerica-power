// The app's turn, or only a reaction when the person's note is social (see social.ts).
import { logError } from '@/lib/observability'
import { runClaudeCodePreviewChatTurn } from '@/routes/agent/chat-preview-turn'
import {
  appendAgentRunDone,
  appendAgentRunTurnComplete,
  finishAgentRun,
} from '@/routes/agent/run-frames'

import { reactInsteadOfTurn } from './social'

import type { PreviewChatTurnArgs, TurnEnd } from '@/routes/agent/chat-preview-run'

export async function chatTurnOrReaction(
  args: PreviewChatTurnArgs & { signedIn?: boolean },
  deps = { react: reactInsteadOfTurn, turn: runClaudeCodePreviewChatTurn },
): Promise<TurnEnd> {
  if (args.queued?.computerWait || args.scheduled) return deps.turn(args)
  const { run } = args
  const reacted = await deps.react(args).catch((error: unknown) => {
    logError('mexerica.social_reaction.failed', error, { session_id: args.sessionId })

    return false
  })

  if (!reacted) return deps.turn(args)
  run.lastFinishReason = 'stop'
  appendAgentRunTurnComplete(run)
  appendAgentRunDone(run)
  finishAgentRun(run)

  return undefined
}
