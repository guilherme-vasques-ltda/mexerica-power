import { hasQueuedTranscriptMessage } from '@/lib/agent/pending-queue'
import { parseSessionExecutionState } from '@/lib/claude-code-preview/runtime-execution-snapshot'
import { settledTurn } from '@/lib/claude-code-preview/session-config-record'

import type { OpenAbAcpClient } from '@/lib/claude-code-preview/openab-acp-client'
import type { PromptTurnArgs } from '@/lib/claude-code-preview/prompt-turn-args'
import type { SessionExecutionState } from '@/lib/claude-code-preview/runtime-execution-snapshot'
import type { TeamSession } from '@/lib/claude-code-preview/team-openab-runtime'

export type PreviewPromptResult = {
  stopReason: string
  unsent?: true
  completionSnapshot?: Promise<SessionExecutionState | null>
}

export async function finishRuntimePrompt(
  client: Pick<OpenAbAcpClient, 'getSessionConfigOptions' | 'getSessionExecutionState'>,
  session: TeamSession,
  result: Record<string, unknown>,
  lastText: string,
  capture?: boolean,
): Promise<PreviewPromptResult> {
  const stopReason = await settledTurn(client, session, result, lastText)
  const completionSnapshot =
    capture && stopReason === 'end_turn'
      ? client
          .getSessionExecutionState(session.openabSessionId)
          .then(parseSessionExecutionState)
          .catch(() => null)
      : undefined

  return { stopReason, completionSnapshot }
}

export async function compactionBlocksPrompt(
  args: PromptTurnArgs,
  sessionId: string,
  fresh: boolean,
) {
  const target = args.compaction?.target

  if (target && (fresh || sessionId !== target.sessionId)) return true

  return hasQueuedTranscriptMessage(
    args.conversationOwnerUserId ?? args.userId,
    args.conversationId,
  )
}
