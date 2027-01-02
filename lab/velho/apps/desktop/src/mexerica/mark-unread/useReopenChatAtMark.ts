import { useEffect } from 'react'

import { openChannelAtPost } from '../../components/channels/postJump'
import { useUnreadMarks } from '../../lib/agentUnreadSessions'

import { reopenDone, reopenTarget } from './visits'

/** Takes an opened chat to the reply it was marked unread from, through the way a link opens it at a post. */
export function useReopenChatAtMark(channelId: string) {
  const target = useUnreadMarks(() => reopenTarget(channelId))

  useEffect(() => {
    if (!target) return
    reopenDone(channelId)
    // A post that is gone leaves the chat at its end.
    openChannelAtPost(channelId, target, { onMissing: () => {} })
  }, [target, channelId])
}
