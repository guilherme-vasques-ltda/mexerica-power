// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/** A session left alone closes. Any use of it starts the count again. */
export const SESSION_IDLE_MS = 30 * 60_000

export function createIdleStop(stop: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let open = false
  let watching = false

  const clear = () => {
    clearTimeout(timer)
    timer = undefined
    open = false
    watching = false
  }
  const start = () => {
    clearTimeout(timer)
    open = true
    timer = watching ? undefined : setTimeout(stop, SESSION_IDLE_MS)
  }

  return {
    start,
    /** Does nothing without a session, so a late event never arms the timer again. */
    used: () => {
      if (open && !watching) start()
    },
    watching(next: boolean) {
      if (watching === next) return
      watching = next
      if (open) start()
    },
    clear,
  }
}
