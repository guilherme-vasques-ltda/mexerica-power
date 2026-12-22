// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/** A session left alone closes. Any use of it starts the count again. */
export const SESSION_IDLE_MS = 30 * 60_000

export function createIdleStop(stop: () => void, idleMs = SESSION_IDLE_MS) {
  let timer: ReturnType<typeof setTimeout> | undefined

  const clear = () => {
    clearTimeout(timer)
    timer = undefined
  }
  const start = () => {
    clear()
    timer = setTimeout(stop, idleMs)
  }

  return {
    start,
    /** Does nothing without a session, so a late event never arms the timer again. */
    used: () => {
      if (timer) start()
    },
    clear,
  }
}
