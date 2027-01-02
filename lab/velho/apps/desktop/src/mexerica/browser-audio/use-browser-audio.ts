import { useCallback, useSyncExternalStore } from 'react'

import { getBrowserAudio, subscribeBrowserAudio } from './store'

export function useBrowserAudio(tabId: string) {
  const subscribe = useCallback(
    (listener: () => void) => subscribeBrowserAudio(tabId, listener),
    [tabId],
  )
  const snapshot = useCallback(() => getBrowserAudio(tabId), [tabId])

  return useSyncExternalStore(subscribe, snapshot)
}
