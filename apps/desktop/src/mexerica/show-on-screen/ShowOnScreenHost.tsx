import { useEffect } from 'react'

import { showOnScreen } from './showOnScreenSession'

/** App-level listener for the "Show on screen" shortcut and the buttons of its floating panel. */
export function ShowOnScreenHost() {
  useEffect(() => {
    const offTrigger = window.api?.onShowOnScreenTriggered?.(
      ({ meeting }) => void showOnScreen.trigger(meeting),
    )
    const offAction = window.api?.onShowOnScreenAction?.((action) => void showOnScreen.act(action))
    const offMeeting = window.api?.onGlobalDictationCancel?.(({ meeting }) => {
      if (meeting) showOnScreen.meetingStarting()
    })

    return () => {
      offTrigger?.()
      offAction?.()
      offMeeting?.()
      showOnScreen.cancel()
    }
  }, [])

  return null
}
