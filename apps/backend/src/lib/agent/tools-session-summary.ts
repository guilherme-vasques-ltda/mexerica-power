// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { serializeSessionCheckpoint } from '@/mexerica/session-checkpoint'

export function conversationSummary(
  c: {
    sessionId: string
    title: string
    createdAt: Date
    lastActiveAt: Date
    messageCount: number
    archivedAt?: Date
    userId: string
    parentSessionId?: string
    avatar?: string
    checkpoint?: unknown
  },
  viewerUserId: string,
  currentSessionId: string,
  showParent = true,
) {
  const checkpoint = serializeSessionCheckpoint(c.checkpoint)

  return {
    session_id: c.sessionId,
    title: c.title,
    created_at: c.createdAt.toISOString(),
    last_active_at: c.lastActiveAt.toISOString(),
    message_count: c.messageCount,
    is_bot: Boolean(c.avatar),
    ...(checkpoint ? { checkpoint } : {}),
    ...(c.parentSessionId && showParent ? { parent_session_id: c.parentSessionId } : {}),
    ...(c.archivedAt ? { archived: true } : {}),
    ...(c.userId === viewerUserId ? {} : { owner: 'teammate' }),
    ...(c.sessionId === currentSessionId ? { is_current_conversation: true } : {}),
  }
}
