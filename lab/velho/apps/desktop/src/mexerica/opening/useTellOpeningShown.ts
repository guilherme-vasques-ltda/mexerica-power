import { useEffect } from 'react'

let told = false

/** Tells the app that the conversations are on screen, once the window has nothing more urgent. */
export function useTellOpeningShown(shown: boolean) {
  useEffect(() => {
    if (!shown || told) return
    told = true
    window.requestIdleCallback?.(() => window.api.mexericaOpeningShown(), { timeout: 1_500 })
  }, [shown])
}
