// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { requeueTurnQueue } from '@/lib/agent/session-released'
import { previewMcpBaseUrl, previewSessionAccess } from '@/lib/claude-code-preview/credentials-mcp'
import { mintTriggerReadOnlyToken } from '@/lib/claude-code-preview/trigger-read-only-token'
import { AppError } from '@/lib/errors'
import { beginMexericaAiTurn, withMexericaAiTurn } from '@/mexerica/ai-gateway-turn'
import { bindHumanTurn } from '@/mexerica/device-apps/human-turn'
import { catalogCoreBytes } from '@/mexerica/mcp-discovery/core-budget'
import { ownerCatalogTurn } from '@/mexerica/mcp-discovery/owner-turn'
import { READ_ONLY_TURN_SERVER } from '@/mexerica/trigger-read-only'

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
  turnKey?: string,
) {
  const { sessionId, teamId, userId } = args

  try {
    if (args.readOnly) {
      const base = previewMcpBaseUrl(true, args.endpoint.backendUrl)

      if (!turnKey || !base?.startsWith('https://'))
        throw new AppError(
          409,
          'trigger_read_only_mcp_unavailable',
          'Read-only trigger tools require a secure backend URL.',
        )
      const token = await mintTriggerReadOnlyToken({ userId, sessionId, teamId, turnKey })

      return {
        mcpServers: [
          {
            type: 'http' as const,
            name: READ_ONLY_TURN_SERVER,
            url: `${base.replace(/\/$/u, '')}/agent-sessions/${sessionId}/teams/${teamId}/trigger-read-only-mcp`,
            headers: [{ name: 'Authorization', value: `Bearer ${token}` }],
          },
        ],
        notices: [],
      }
    }
    if (turnKey) {
      executions.set(prepared, {
        turnKey,
        nonce: await beginMexericaAiTurn(sessionId, userId, turnKey),
      })
    }
    const turn = ownerCatalogTurn(args, turnKey)
    const coreBytes = turn
      ? await catalogCoreBytes({ sessionId, teamId, userId }).catch(() => {})
      : undefined

    const access = await previewSessionAccess(
      sessionId,
      teamId,
      args.actorUserId ?? userId,
      userId,
      {
        ...args.endpoint,
        ...prepared.accessOptions,
        ...(turn && coreBytes !== undefined ? { catalog: { turn, coreBytes } } : {}),
      },
    )

    await bindHumanTurn(args, turnKey, access.mcpServers)

    return await withMexericaAiTurn(access, mexericaAiTurn(args, prepared))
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
        mexericaAiTurn(args, prepared),
      )
    ).runtimeEnv
}

/**
 * Each execution's own turn key and the nonce it recorded beside it when it began. Its token is
 * minted and renewed for these alone, never for whatever the conversation holds by then.
 */
const executions = new WeakMap<PreparedPreviewTurn, { turnKey: string; nonce?: string }>()

/** The execution IA do Mexerica may spend for, minted beside the conversation token. */
const mexericaAiTurn = (args: PreviewChatTurnArgs, prepared: PreparedPreviewTurn) => ({
  sessionId: args.sessionId,
  teamId: args.teamId,
  actorUserId: args.actorUserId ?? args.userId,
  ownerUserId: args.userId,
  humanTurn: args.humanTurn,
  ...executions.get(prepared),
})
