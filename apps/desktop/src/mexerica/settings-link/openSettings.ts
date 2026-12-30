import { useEffect } from 'react'

import { openUpdates, UPDATES_SETTINGS_KEY } from '../desktop-updates/open.ts'

import { leaveSettings } from './leaveGuard.ts'

// A view with no handle on the workspace (a chat card) asks it to open a Settings section.
const OPEN_SETTINGS = 'mexerica:open-settings'

type SettingsEvent = CustomEvent<string | { section: string; filter: string }> & {
  origin?: HTMLElement
}

/** Opens Settings on `section` in the window's active pane. */
export function requestSettingsSection(section: string, filter?: string, origin?: HTMLElement) {
  if (section === UPDATES_SETTINGS_KEY) {
    openUpdates()

    return
  }
  leaveSettings(() =>
    window.dispatchEvent(
      Object.assign(
        new CustomEvent(OPEN_SETTINGS, { detail: filter ? { section, filter } : section }),
        {
          origin,
        },
      ),
    ),
  )
}

/** The pane's side: only the active one opens, so a request opens Settings once. */
export function useSettingsRequests(
  open: (section: string, filter?: string, origin?: HTMLElement) => void,
  active: boolean,
) {
  useEffect(() => {
    if (!active) return
    const listener = (event: Event) => {
      const { detail, origin } = event as SettingsEvent

      if (typeof detail === 'string') open(detail, undefined, origin)
      else open(detail.section, detail.filter, origin)
    }

    window.addEventListener(OPEN_SETTINGS, listener)

    return () => window.removeEventListener(OPEN_SETTINGS, listener)
  }, [open, active])
}
