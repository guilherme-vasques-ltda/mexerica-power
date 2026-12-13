import { useEffect } from 'react'

// A view with no handle on the workspace (a chat card) asks it to open a Settings section.
const OPEN_SETTINGS = 'mexerica:open-settings'

/** Opens Settings on `section` in the window's active pane. */
export function requestSettingsSection(section: string) {
  window.dispatchEvent(new CustomEvent(OPEN_SETTINGS, { detail: section }))
}

/** The pane's side: only the active one opens, so a request opens Settings once. */
export function useSettingsRequests(open: (section: string) => void, active: boolean) {
  useEffect(() => {
    if (!active) return
    const listener = (event: Event) => {
      const section = (event as CustomEvent<unknown>).detail

      if (typeof section === 'string') open(section)
    }

    window.addEventListener(OPEN_SETTINGS, listener)

    return () => window.removeEventListener(OPEN_SETTINGS, listener)
  }, [open, active])
}
