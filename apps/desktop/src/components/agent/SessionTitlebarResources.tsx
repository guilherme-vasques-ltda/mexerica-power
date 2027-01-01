import { useEffect, useState } from 'react'

import { agentApi } from '../../api/agent-api'
import { chatChanged, pollChat } from '../../mexerica/chat-relist/chatPace'
import { SessionResources } from '../sidebar/SessionResources'

import type { SessionResource } from '../../api/session-resource-types'

export function SessionTitlebarResources({
  sessionId,
  teamId,
  onOpen,
  onOpenTab,
}: {
  sessionId: string
  teamId: string
  onOpen: (url: string, external: boolean) => void
  onOpenTab: (tabId: string) => void
}) {
  const [resources, setResources] = useState<SessionResource[]>([])

  useEffect(() => {
    let disposed = false
    const refresh = () => {
      void agentApi
        .agentGetSessionResources(sessionId, teamId)
        .then((result) => {
          if (!disposed) setResources(result.resources)
        })
        .catch(() => {})
    }

    refresh()
    // The read on return only starts the server's recheck of pull requests and issues; the next
    // tick shows what it found.
    const refreshIfVisible = () => {
      if (document.visibilityState !== 'hidden') refresh()
    }
    const onVisible = () => {
      chatChanged(sessionId)
      refreshIfVisible()
    }
    const stop = pollChat({ teamId, sessionId }, refreshIfVisible, 5000)

    document.addEventListener('visibilitychange', onVisible)

    return () => {
      disposed = true
      stop()
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [sessionId, teamId])

  return (
    <SessionResources
      titlebar
      resources={resources}
      sessionId={sessionId}
      teamId={teamId}
      onOpen={onOpen}
      onOpenTab={onOpenTab}
    />
  )
}
