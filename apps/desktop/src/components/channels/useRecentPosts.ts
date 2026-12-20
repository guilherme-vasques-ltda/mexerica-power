import { useCallback, useLayoutEffect, useRef, useState } from 'react'

import { CONVERSATION_TAIL_LIMIT } from '../agent/panel/taskTranscript'

import { usePostJump } from './postJump'

import type { AgentPersistedMessage } from '../../api'

export function useRecentPosts(messages: AgentPersistedMessage[], channelId: string) {
  const [whole, setWhole] = useState<string>()
  const anchorRef = useRef<string | null>(null)
  const from = whole === channelId ? 0 : Math.max(0, messages.length - CONVERSATION_TAIL_LIMIT)
  const jump = usePostJump(channelId)

  if (from > 0 && jump && messages.slice(0, from).some((message) => message.id === jump))
    setWhole(channelId)

  const showEarlier = useCallback(() => {
    anchorRef.current = messages[from]?.id ?? null
    setWhole(channelId)
  }, [channelId, from, messages])

  useLayoutEffect(() => {
    const top = anchorRef.current

    if (!top || whole !== channelId) return
    anchorRef.current = null
    document.querySelector(`[data-post-id="${CSS.escape(top)}"]`)?.scrollIntoView()
  }, [whole, channelId])

  return { from, showEarlier }
}
