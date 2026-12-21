import { config } from '@/config'
import { isBot } from '@/lib/agent/db/read-state'
import { agentConversations } from '@/lib/agent/db/shared'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { AppError } from '@/lib/errors'
import { ownNativeTopic } from '@/mexerica/bot-topics/root'

import { ENGINE } from './report'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { RuntimeInstance } from '@/lib/claude-code-preview/runtime-instances'

type Placement = Pick<AgentConversation, 'agentRuntime' | 'runtimeId'>

type Conversation = Placement &
  Pick<AgentConversation, 'userId' | 'sessionId' | 'kind' | 'avatar' | 'workspace' | 'botTopicOf'>

export function isEngineBot(row: Conversation | null) {
  return (
    config.mexericaEngineEnabled &&
    row?.agentRuntime === ENGINE &&
    isBot(row) &&
    !row.workspace &&
    parseLocalRuntimeId(row.runtimeId ?? '')?.provider === ENGINE
  )
}

export async function assertEngineSession(
  teamId: string,
  conversation: Conversation | null,
  instance: RuntimeInstance | undefined,
  control: boolean,
) {
  // A control request may hold only the current session address.
  const bot =
    control && conversation && !conversation.avatar
      ? await agentConversations().findOne(
          { teamId, sessionId: conversation.sessionId, userId: conversation.userId },
          {
            projection: {
              agentRuntime: 1,
              runtimeId: 1,
              avatar: 1,
              kind: 1,
              workspace: 1,
              botTopicOf: 1,
              sessionId: 1,
              userId: 1,
            },
          },
        )
      : conversation

  if (
    instance?.kind !== 'local' ||
    instance.local?.engine?.origin !== 'embedded' ||
    instance.local.ownerUserId !== conversation?.userId ||
    bot?.runtimeId !== instance.id
  )
    throw new AppError(409, 'engine_unavailable', 'Choose a connected engine on your computer.')
  const allowed = bot.botTopicOf
    ? await ownNativeTopic(bot.sessionId, { userId: bot.userId, teamId }, instance.id)
    : isEngineBot(bot)

  if (!allowed)
    throw new AppError(409, 'engine_unavailable', 'Choose a connected engine on your computer.')
}

// Only the Bot settings flow pairs or changes an embedded installation.
export function assertGeneralRuntime(provider: string | undefined, ...ids: (string | undefined)[]) {
  if (provider === ENGINE || ids.some((id) => id && parseLocalRuntimeId(id)?.provider === ENGINE))
    throw new AppError(409, 'engine_choice_required', 'Choose the engine in Bot settings.')
}

export function assertTranscriptRuntime(
  saved: Placement | null,
  importing: boolean,
  provider?: string,
  runtimeId?: string,
) {
  // A normal snapshot of a Bot's chat is still acknowledged as server-authoritative.
  if (saved?.agentRuntime === ENGINE && !importing) return
  assertGeneralRuntime(provider, runtimeId)
  if (saved) assertGeneralRuntime(saved.agentRuntime, saved.runtimeId)
}
