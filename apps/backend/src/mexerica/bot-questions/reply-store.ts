import { agentConversations } from '@/lib/agent/db/shared'

import { MAX_WAITING } from './pass'

import type { BotPass, StoredBotPass } from './pass'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { ClientSession } from 'mongodb'

export type ReplyDebit = { pass: StoredBotPass; replies: BotPass['waiting'] }

export async function spendReply(
  source: AgentConversation,
  replies: ReplyDebit['replies'],
  session?: ClientSession,
): Promise<ReplyDebit | undefined> {
  const pass = source.mexericaBotPass

  if (!pass) return undefined
  const { matchedCount } = await agentConversations().updateOne(
    {
      sessionId: source.sessionId,
      teamId: source.teamId,
      'claudeCodePreviewContext.activeTurnKey': source.claudeCodePreviewContext?.activeTurnKey ?? {
        $exists: false,
      },
      'mexericaBotPass.passes': pass.passes,
      'mexericaBotPass.turnKey': pass.turnKey ?? { $exists: false },
      'mexericaBotPass.waiting': pass.waiting ?? [],
    },
    { $pullAll: { 'mexericaBotPass.waiting': replies } },
    { session },
  )

  return matchedCount ? { pass: { ...pass, waiting: [] }, replies } : undefined
}

export function refundReply(
  scope: { sessionId: string; teamId: string; userId?: string },
  { pass, replies }: ReplyDebit,
  session?: ClientSession,
) {
  const refunded = { $literal: replies }

  return agentConversations().updateOne(
    scope,
    [
      {
        $set: {
          mexericaBotPass: {
            $mergeObjects: [
              { $ifNull: ['$mexericaBotPass', { $literal: pass }] },
              {
                waiting: {
                  $slice: [
                    {
                      $concatArrays: [
                        refunded,
                        {
                          $filter: {
                            input: { $ifNull: ['$mexericaBotPass.waiting', []] },
                            cond: { $not: [{ $in: ['$$this', refunded] }] },
                          },
                        },
                      ],
                    },
                    MAX_WAITING,
                  ],
                },
              },
            ],
          },
        },
      },
    ],
    { session },
  )
}
