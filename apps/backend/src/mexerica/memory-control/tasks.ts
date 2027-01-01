// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { getConversationBySessionId } from '@/lib/agent/db'
import { externalLinks, privateAppTask } from '@/mexerica/internal-audience'
import { projectBotAbove } from '@/mexerica/projects/bot-marker'

import type { Owner } from './settings'

export async function ownedPrivateTask(owner: Owner, sessionId: string) {
  const task = await getConversationBySessionId(sessionId)

  return !!task && privateAppTask(task, { ...owner, sessionId }, await externalLinks([sessionId]))
}

export async function privateReviewTask(owner: Owner, sessionId: string) {
  const task = await getConversationBySessionId(sessionId)

  return Boolean(
    task &&
    !task.mexericaProjectId &&
    !projectBotAbove(task) &&
    !task.reservedFromBots &&
    !task.reservedMemberId &&
    !task.agentSessionIds?.length &&
    (!task.memoryProvider || task.memoryProvider === 'native') &&
    privateAppTask(task, { ...owner, sessionId }, await externalLinks([sessionId]), true),
  )
}
