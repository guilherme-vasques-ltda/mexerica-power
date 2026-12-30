// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useContext, useEffect } from 'react'

import { WorkspaceTabContext } from '../../../hooks/useWorkspaceTab.ts'
import {
  receiveConversationReadStates,
  refreshSessionReader,
  registerSessionReader,
} from '../../../lib/agentUnreadSessions.ts'

import type { AgentConversationDetail } from '../../../api/agent-types'

type CaptureUnreadReply = () => (reply: AgentConversationDetail['firstUnreadReply']) => void

// Two panes can show the same session. Keep each registration independent.
const visibleReaders = new Set<{ sessionId: string }>()

function reportVisibleSessions() {
  const ids = [...visibleReaders].map((reader) => reader.sessionId)

  void window.api.agentSetVisibleSessions(ids).catch(() => {
    // Best effort during window teardown. Never block read receipts.
  })
}

/** Mounted main-pane conversations are visible without a workspace tab provider.
 * Keep-alive workspace tabs still require their explicit active flag. */
export function useConversationRead(
  sessionId: string,
  visible: boolean,
  teamId?: string,
  captureUnreadReply?: CaptureUnreadReply,
) {
  const workspaceTab = useContext(WorkspaceTabContext)
  const onScreen = visible && (workspaceTab?.isActive ?? true)

  useEffect(() => {
    if (!onScreen || !sessionId) return
    let awaitingPosition = Boolean(captureUnreadReply)
    let closed = false
    const isReading = () =>
      !awaitingPosition && document.visibilityState !== 'hidden' && document.hasFocus()
    const unregister = registerSessionReader(sessionId, isReading)
    const reader = { sessionId }
    const syncVisibility = () => {
      if (document.visibilityState === 'hidden') visibleReaders.delete(reader)
      else visibleReaders.add(reader)
      reportVisibleSessions()
    }
    const markIfFocused = () => refreshSessionReader(sessionId)

    syncVisibility()
    if (captureUnreadReply) {
      const capture = captureUnreadReply()

      void window.api
        .agentGetConversation(sessionId, teamId, {
          tail: 1,
          runtimeState: 'omit',
          messages: 'omit',
          reopenUnread: true,
        })
        .then((detail) => {
          if (closed) return
          receiveConversationReadStates([detail])
          capture(detail.firstUnreadReply)
        })
        .catch(() => {
          // The transcript still opens normally when the position is unavailable.
        })
        .finally(() => {
          if (closed) return
          awaitingPosition = false
          markIfFocused()
        })
    }
    document.addEventListener('visibilitychange', syncVisibility)
    window.addEventListener('focus', markIfFocused)
    document.addEventListener('visibilitychange', markIfFocused)

    return () => {
      closed = true
      document.removeEventListener('visibilitychange', syncVisibility)
      visibleReaders.delete(reader)
      reportVisibleSessions()
      unregister()
      window.removeEventListener('focus', markIfFocused)
      document.removeEventListener('visibilitychange', markIfFocused)
    }
  }, [captureUnreadReply, onScreen, sessionId, teamId])
}
