import { useEffect } from 'react'

type Ask = (proceed: () => void) => void

let guard: Ask | undefined

/** Runs `proceed`, after the open editor with unsaved edits agrees to let them go. */
export function leaveSettings(proceed: () => void) {
  if (guard) guard(proceed)
  else proceed()
}

/** While `active`, leaving the current Settings page asks first. `ask` must be stable. */
export function useLeaveGuard(active: boolean, ask: Ask) {
  useEffect(() => {
    if (!active) return
    guard = ask

    return () => {
      if (guard === ask) guard = undefined
    }
  }, [active, ask])
}
