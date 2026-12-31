import { useEffect } from 'react'

import { api } from '../../api'

import { FOCUSED_POLL_MS, isResting } from './listPace'

/**
 * Tells the server that the person is at this computer while the list rests, so their phone does
 * not ring for what they are looking at. It asks for one row: every server takes the hint there.
 */
export function useAtDesk(teamId: string) {
  useEffect(() => {
    const tell = () => {
      if (document.visibilityState !== 'visible' || !document.hasFocus() || !isResting(teamId))
        return
      void api
        .agentListConversations(teamId, {
          scope: 'mine',
          archived: 'exclude',
          limit: 1,
          desktopFocused: true,
        })
        .catch(() => {
          // The next one tells it.
        })
    }
    const timer = setInterval(tell, FOCUSED_POLL_MS)

    window.addEventListener('focus', tell)

    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', tell)
    }
  }, [teamId])
}
