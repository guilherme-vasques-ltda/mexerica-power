// When the work on a cloud computer is done and handed over, by the rule that already decides which
// finished Tasks may be put away: nothing asked, waiting, scheduled or left running.
import { agentConversations } from '@/lib/agent/db/shared'
import { forgetConversationPreviewSession } from '@/lib/agent/db/conversations-runtime'
import { onDevice } from '@/lib/agent/deliver-waiting-answers'

import { workState } from '../task-completion/work'

const worksOn = (userId: string, deviceId: string) =>
  agentConversations().find(onDevice(userId, deviceId)).toArray()

export async function workDelivered(userId: string, deviceId: string): Promise<boolean> {
  const rows = await worksOn(userId, deviceId)

  if (!rows.length || rows.some((row) => row.mexericaLastTurn?.ended !== 'normal')) return false
  for (const row of rows) if ((await workState(row)) !== 'clear') return false

  return true
}

export async function endSessions(userId: string, deviceId: string): Promise<void> {
  for (const { sessionId, teamId, claudeCodePreview } of await worksOn(userId, deviceId))
    if (teamId && claudeCodePreview?.openabSessionId)
      await forgetConversationPreviewSession(sessionId, teamId, claudeCodePreview.openabSessionId)
}
