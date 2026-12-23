import { agentConversations } from '@/lib/agent/db/shared'

import { reservedRootOf } from './boundary'
import { askOwnerToShare } from './share'

import type { ShareCardContext, ShareDeps } from './share'

/**
 * Before a message leaves a reserved Bot for another conversation: the owner approves this exact text
 * to this exact destination on the approval card, or nothing is sent. A message into a reserved Bot
 * from outside is left for the thread bridge to refuse, and a message inside one boundary is free.
 */
export async function threadShareGate(
  ctx: ShareCardContext,
  targetSessionId: string,
  text: string,
  deps?: ShareDeps,
): Promise<{ refusal: string } | { approved?: true }> {
  const [from, to] = await Promise.all([
    reservedRootOf(ctx.sessionId),
    reservedRootOf(targetSessionId),
  ])

  if (!from || from === to || to) return {}
  const [bot, target] = await Promise.all([
    agentConversations().findOne({ sessionId: from }, { projection: { title: 1, userId: 1 } }),
    agentConversations().findOne({ sessionId: targetSessionId }, { projection: { title: 1 } }),
  ])

  if (!target) return {}
  if (!bot) return { refusal: 'The reserved Bot could not be found, so its owner cannot be asked.' }
  const refusal = await askOwnerToShare(
    ctx,
    { kind: 'message', bot: bot.title, owner: bot.userId, destination: target.title, text },
    deps,
  )

  return refusal ? { refusal } : { approved: true }
}
