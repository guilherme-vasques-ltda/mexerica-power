// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { assertNotChannel } from '@/lib/agent/db/channels'
import { fallBackBeforeTurn } from '@/lib/claude-code-preview/runtime-fallback'
import { AppError } from '@/lib/errors'
import { resolveBotTopicRoot } from '@/mexerica/bot-topics/root'
import { assertGeneralRuntime, isEngineBot } from '@/mexerica/engine/placement'

import { assertConversationSendable, resolveReadableConversationForResume } from './team-scope'

import type { AgentChatBody } from './types'

/**
 * The conversation a chat post is for: the one to resume, or the one sent to,
 * moved down its owner's fallback list when its agent is unreachable. A channel
 * has no agent, so it is refused here, before any of the post is written.
 */
export async function resolveChatConversation(
  body: Pick<
    AgentChatBody,
    | 'id'
    | 'resume'
    | 'agentRuntime'
    | 'runtimeId'
    | 'workspace'
    | 'computerWait'
    | 'mexericaProjectId'
    | 'mexericaProjectGroupId'
  >,
  userId: string,
  teamId: Parameters<typeof assertConversationSendable>[2],
  keepRuntime = false,
) {
  const conversation = body.resume
    ? await resolveReadableConversationForResume(body.id, userId, teamId)
    : await assertConversationSendable(body.id, userId, teamId)
  const topicRoot = conversation?.botTopicOf ? await resolveBotTopicRoot(conversation) : null

  if (conversation?.botTopicOf && !body.resume) {
    if (!topicRoot) throw new AppError(404, 'not_found', 'Bot not found')
    if (body.workspace || body.mexericaProjectId || body.mexericaProjectGroupId)
      throw new AppError(409, 'invalid_request', 'A private topic cannot be moved into a project')
  }
  const target =
    body.resume || body.computerWait || keepRuntime
      ? conversation
      : await fallBackBeforeTurn(conversation, userId)

  assertNotChannel(target)
  const nativeTopic =
    target?.botTopicOf && isEngineBot(topicRoot) && target.runtimeId === topicRoot?.runtimeId

  if ((!isEngineBot(target) && !nativeTopic) || body.workspace) {
    assertGeneralRuntime(body.agentRuntime, body.runtimeId)
    assertGeneralRuntime(target?.agentRuntime, target?.runtimeId)
  }

  return target
}
