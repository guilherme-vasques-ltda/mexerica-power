import { randomUUID } from 'node:crypto'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'

import { groupBotPause, groupBotPauseField } from './state'

import type { AgentConversation } from '@/lib/agent/db/shared'

export type GroupBotPauseReceipt = { version: string; through: number; lead: string | null }

async function nextPostIndex(channel: AgentConversation) {
  const post = await agentMessages().findOne(
    { sessionId: channel.sessionId, userId: channel.userId },
    { sort: { index: -1 }, projection: { index: 1 } },
  )

  return (post?.index ?? -1) + 1
}

export async function groupBotPauseReceipt(
  channel: AgentConversation,
  botId: string,
): Promise<GroupBotPauseReceipt> {
  const state = groupBotPause(channel, botId)

  if (!state?.paused)
    throw new AppError(409, 'group_bot_active', 'This agent is active in the group.')

  return {
    version: state.version,
    through: await nextPostIndex(channel),
    lead: channel.leadAgentSessionId ?? null,
  }
}

export async function setGroupBotPause(
  channel: AgentConversation,
  botId: string,
  receipt?: GroupBotPauseReceipt,
) {
  const field = groupBotPauseField(botId)
  const state = groupBotPause(channel, botId)
  const scope = {
    sessionId: channel.sessionId,
    userId: channel.userId,
    teamId: channel.teamId,
    kind: 'channel' as const,
    archivedAt: { $exists: false },
    ...(channel.group
      ? { group: true as const, agentSessionIds: botId }
      : {
          agentSessionIds: channel.agentSessionIds,
          participantIds: channel.participantIds ?? { $exists: false },
        }),
    leadAgentSessionId: channel.leadAgentSessionId ?? { $exists: false },
  }
  const version = randomUUID()
  let skipBefore = state?.skipBefore ?? 0
  let pausedAt: number | undefined

  if (receipt) {
    const current = await groupBotPauseReceipt(channel, botId)

    if (
      current.version !== receipt.version ||
      current.lead !== receipt.lead ||
      current.through !== receipt.through
    )
      throw reviewChanged()
    skipBefore = receipt.through
  } else {
    if (state?.paused) return
    pausedAt = await nextPostIndex(channel)
  }

  const result = await agentConversations().updateOne(
    {
      ...scope,
      [`${field}.version`]: state?.version ?? { $exists: false },
      transcriptUpdatedAt: channel.transcriptUpdatedAt ?? { $exists: false },
    },
    [
      {
        $set: {
          // Keep a legacy group a group when people or agents leave it.
          ...(!channel.group ? { group: true } : {}),
          ...(receipt
            ? {
                [`agentReadIndex.${botId}`]: {
                  $max: [{ $ifNull: [`$agentReadIndex.${botId}`, -1] }, receipt.through - 1],
                },
              }
            : {}),
          [field]: {
            $literal: {
              version,
              skipBefore,
              ...(pausedAt === undefined ? {} : { paused: { at: new Date(), from: pausedAt } }),
            },
          },
        },
      },
    ],
  )

  if (!result.matchedCount) throw reviewChanged()
}

function reviewChanged() {
  return new AppError(
    409,
    'group_bot_pause_changed',
    'The group changed. Review its messages again.',
  )
}
