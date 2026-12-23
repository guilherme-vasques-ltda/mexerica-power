// "Mark as unread from here", among the actions of a reply in a Task (MEP-1774).
import { Button } from '../../components/ui/button'
import {
  canMarkUnread,
  isMarkedUnread,
  unreadFrom,
  useUnreadMarks,
} from '../../lib/agentUnreadSessions'

import { replyMarkAction } from './actions'

export function MarkUnreadButton({
  sessionId,
  messageId,
}: {
  sessionId: string
  messageId: string
}) {
  const offered = useUnreadMarks(() => canMarkUnread(sessionId))

  useUnreadMarks(() => isMarkedUnread(sessionId) && unreadFrom(sessionId) === messageId)
  if (!offered) return null
  const { label, icon: Icon, run } = replyMarkAction(sessionId, messageId)

  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className="size-7 text-tertiary"
      title={label}
      aria-label={label}
      onClick={run}
    >
      <Icon className="size-3.5" />
    </Button>
  )
}
