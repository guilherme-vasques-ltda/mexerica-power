import { useEffect } from 'react'

import { leaveSettings } from './leaveGuard.ts'

// A view with no handle on the workspace (a chat card) asks it to open a Settings section.
const OPEN_SETTINGS = 'mexerica:open-settings'

/** Opens Settings on `section` in the window's active pane. */
export function requestSettingsSection(section: string, filter?: string) {
  leaveSettings(() =>
    window.dispatchEvent(
      new CustomEvent(OPEN_SETTINGS, { detail: filter ? { section, filter } : section }),
    ),
  )
}

/** The pane's side: only the active one opens, so a request opens Settings once. */
export function useSettingsRequests(
  open: (section: string, filter?: string) => void,
  active: boolean,
) {
  useEffect(() => {
    if (!active) return
    const listener = (event: Event) => {
      const { detail } = event as CustomEvent<string | { section: string; filter: string }>

      if (typeof detail === 'string') open(detail)
      else open(detail.section, detail.filter)
    }

    window.addEventListener(OPEN_SETTINGS, listener)

    return () => window.removeEventListener(OPEN_SETTINGS, listener)
  }, [open, active])
}
