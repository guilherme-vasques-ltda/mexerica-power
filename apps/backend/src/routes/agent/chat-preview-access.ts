// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { requeueTurnQueue } from '@/lib/agent/session-released'
import { previewSessionAccess } from '@/lib/claude-code-preview/credentials-mcp'
import { withMexericaAiTurn } from '@/mexerica/ai-gateway-turn'

import type { PreparedPreviewTurn } from './chat-preview-prepare'
import type { PreviewChatTurnArgs } from './chat-preview-turn'

/**
 * This turn's MCP servers and runtime env. Minting the conversation token can
 * fail (for example a KMS outage) after the turn took its queue; nothing has
 * reached the runtime yet, so hand the carried inputs back and release the turn.
 * `release` drops this turn's other process-local state (its frame bridge).
 */
export async function previewTurnAccess(
  args: PreviewChatTurnArgs,
  prepared: PreparedPreviewTurn,
  release: () => void,
) {
  const { sessionId, teamId, userId } = args

  try {
    return await withMexericaAiTurn(
      await previewSessionAccess(sessionId, teamId, args.actorUserId ?? userId, userId, {
        ...args.endpoint,
        ...prepared.accessOptions,
      }),
      mexericaAiTurn(args),
    )
  } catch (err) {
    release()
    await requeueTurnQueue(
      userId,
      sessionId,
      prepared.carried,
      args.queued,
      undefined,
      !args.direct,
    )
    await prepared.clearActiveTurn()
    throw err
  }
}

/** Mints this turn's runtime env again, so a long turn can be handed fresh credentials. */
export function renewPreviewTurnEnv(args: PreviewChatTurnArgs, prepared: PreparedPreviewTurn) {
  const { sessionId, teamId, userId } = args

  return async () =>
    (
      await withMexericaAiTurn(
        await previewSessionAccess(sessionId, teamId, args.actorUserId ?? userId, userId, {
          ...args.endpoint,
          ...prepared.accessOptions,
          includeCustomMcp: false,
        }),
        mexericaAiTurn(args),
      )
    ).runtimeEnv
}

/** The turn IA do Mexerica may spend for, minted beside the conversation token. */
const mexericaAiTurn = (args: PreviewChatTurnArgs) => ({
  sessionId: args.sessionId,
  teamId: args.teamId,
  actorUserId: args.actorUserId ?? args.userId,
  ownerUserId: args.userId,
  humanTurn: args.humanTurn,
})
