// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { openOrReuseClarification } from '@/lib/agent/db/open-clarification'
import { entityLink } from '@/lib/agent/entity-link'
import { toolError, toolResult } from '@/lib/mcp/protocol'
import { logError } from '@/lib/observability'

import { TOOL_PRESENTATION, isSimpleClarification } from '../preview-tool-presentation'

import { askedInChannel } from './decision-requests'

import type { PreviewToolContext } from '../preview-tool-context'
import type { AiSdkToolLike } from './ai-sdk-adapter'
import type { ExplicitUserDecision } from '@/lib/agent/tools-skilled/types'

export async function privateClarification(
  ctx: PreviewToolContext,
  tool: AiSdkToolLike,
  args: Record<string, unknown>,
) {
  const { turnKey, userId, teamId, sessionId } = ctx

  if (
    !config.mexericaReuseOpenClarifications ||
    !turnKey ||
    ctx.callerTurnKey !== turnKey ||
    ctx.callerTurnOrigin !== 'user' ||
    ctx.turnOrigin !== 'user' ||
    !ctx.turnHuman ||
    (ctx.conversationOwnerUserId ?? userId) !== userId ||
    ctx.slackThread ||
    !isSimpleClarification(args)
  )
    return

  try {
    if ((await askedInChannel(ctx, 'preference')).channelId) return
    const toolCallId = `nuphos-${randomUUID()}`
    const output = (await tool.execute!(args, {
      toolCallId,
      messages: [],
      abortSignal: new AbortController().signal,
    })) as ExplicitUserDecision & Record<string, unknown>
    const { question, body, options, multiSelect } = output
    const result = await openOrReuseClarification(
      { turnKey, userId, teamId, sessionId },
      {
        id: toolCallId,
        category: 'preference',
        question,
        ...(body ? { body } : {}),
        ...(options ? { options } : {}),
        ...(multiSelect ? { multiSelect } : {}),
        askedAt: new Date(),
      },
    )

    if (!result) return
    const { requestId, reused } = result

    return {
      ...toolResult({
        ...(reused
          ? {
              ok: true,
              status: 'awaiting_user_decision',
              reusedOpenQuestion: true,
              instruction:
                'The identical question is still open. Wait for its answer without asking again or acting on a guess.',
            }
          : output),
        requestId,
        ...entityLink('decision', requestId),
      }),
      _meta: { [TOOL_PRESENTATION]: 'runtime' },
    }
  } catch (err) {
    logError('agent.pending_decision.private_clarification_failed', err, { session_id: sessionId })

    return toolError('Could not save the question. Try again.')
  }
}
