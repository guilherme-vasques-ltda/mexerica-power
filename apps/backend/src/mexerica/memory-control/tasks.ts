// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { getConversationBySessionId } from '@/lib/agent/db'
import { externalLinks, privateAppTask } from '@/mexerica/internal-audience'

import type { Owner } from './settings'

export async function ownedPrivateTask(owner: Owner, sessionId: string) {
  const task = await getConversationBySessionId(sessionId)

  return !!task && privateAppTask(task, { ...owner, sessionId }, await externalLinks([sessionId]))
}
