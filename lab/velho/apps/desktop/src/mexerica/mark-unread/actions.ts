import { MessageSquareCheck, MessageSquareDot } from 'lucide-react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import {
  canMarkUnread,
  isMarkedUnread,
  markSessionReadNow,
  markSessionUnread,
  unreadFrom,
} from '../../lib/agentUnreadSessions'

import type { ContextMenuItem } from '../../components/ContextMenu'

function markErrorText(code: string | undefined): string {
  return code === 'message_not_found'
    ? t('The conversation changed. Try again.')
    : t('Check your connection and try again.')
}

/** Marks from this reply, or the whole conversation without one. */
export const markUnread = (sessionId: string, messageId?: string) =>
  markSessionUnread(sessionId, messageId).catch((error: unknown) =>
    toast.apiError(t('Could not mark as unread'), error, { safeDescription: markErrorText }),
  )

/** The one action a reply offers: taking its own mark back, or marking from it. */
export function replyMarkAction(sessionId: string, messageId: string) {
  return isMarkedUnread(sessionId) && unreadFrom(sessionId) === messageId
    ? {
        label: t('Mark as read'),
        icon: MessageSquareCheck,
        run: () => markSessionReadNow(sessionId),
      }
    : {
        label: t('Mark as unread from here'),
        icon: MessageSquareDot,
        run: () => void markUnread(sessionId, messageId),
      }
}

/** The same, in a post's right-click menu; nothing on the person's own, or where it is not offered. */
export function replyMarkItems(
  sessionId: string,
  messageId: string,
  mine = false,
): ContextMenuItem[] {
  if (mine || !canMarkUnread(sessionId)) return []
  const { label, icon, run } = replyMarkAction(sessionId, messageId)

  return [{ key: 'mark-unread', label, icon, onSelect: run }]
}

/** The whole conversation, in its row's menu in the sidebar. */
export function rowMarkItems(sessionId: string): ContextMenuItem[] {
  if (!canMarkUnread(sessionId)) return []

  return [
    isMarkedUnread(sessionId)
      ? {
          key: 'mark-read',
          label: t('Mark as read'),
          icon: MessageSquareCheck,
          onSelect: () => markSessionReadNow(sessionId),
        }
      : {
          key: 'mark-unread',
          label: t('Mark as unread'),
          icon: MessageSquareDot,
          onSelect: () => void markUnread(sessionId),
        },
  ]
}
