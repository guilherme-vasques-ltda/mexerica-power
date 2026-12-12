// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { getConversationBySessionId } from '@/lib/agent/db'
import { generalAccessOf, isBot } from '@/lib/agent/db/access'
import { sessionThreadResources } from '@/lib/agent/session-thread-resources'
import { getLarkAgentThreadBySessionId } from '@/lib/lark/agent-bot'

import type { Owner } from './settings'

export async function ownedPrivateTask({ userId, teamId }: Owner, sessionId: string) {
  const task = await getConversationBySessionId(sessionId)

  if (
    !task ||
    task.userId !== userId ||
    task.teamId !== teamId ||
    task.sessionId !== sessionId ||
    generalAccessOf(task) !== 'none' ||
    task.participantIds?.length ||
    task.kind ||
    isBot(task) ||
    task.external ||
    task.archivedAt ||
    task.parentSessionId ||
    task.webhookId ||
    task.delegation ||
    task.originChannelIds?.length ||
    task.metadata?.source !== 'app'
  )
    return false
  const [threads, lark] = await Promise.all([
    sessionThreadResources([{ sessionId, firstMessage: '' }]),
    getLarkAgentThreadBySessionId(sessionId),
  ])

  return !threads.has(sessionId) && !lark
}
