// Mexerica: whether macOS lets this app record the screen, as Live needs to know it.
// A running app keeps the first answer macOS gave it, so the answer comes from a fresh helper
// each time (screen-permission-probe.ts). Live asks only when frames keep failing, and while
// it is paused for the grant it asks again every few seconds and goes on once it is given.

const FAILED_FRAMES = 3
const WAIT_MS = 2_000

export function createScreenPermission(options: {
  probe: () => Promise<boolean>
  /** The grant came back while Live waited for it. */
  granted: () => void
  failedFrames?: number
  waitMs?: number
}) {
  const failedFrames = options.failedFrames ?? FAILED_FRAMES
  let missing = false
  let failures = 0
  let sent = 0
  let asking: Promise<void> | undefined
  let timer: ReturnType<typeof setInterval> | undefined

  function ask() {
    const since = sent

    asking ??= options
      .probe()
      .catch(() => false)
      .then((allowed) => {
        // A frame that went out while macOS was asked shows the grant is there.
        if (!allowed && sent !== since) return
        missing = !allowed
        if (allowed && timer) options.granted()
      })
      .finally(() => {
        asking = undefined
      })

    return asking
  }

  return {
    /** macOS said no the last time it was asked. */
    missing: () => missing,
    ask,
    frameFailed() {
      failures++
      if (failures < failedFrames) return
      failures = 0
      void ask()
    },
    frameSent() {
      sent++
      failures = 0
      missing = false
    },
    /** While Live is paused for the grant, ask again until it is given. */
    wait(on: boolean) {
      if (!on) {
        // Once the pause is over (resumed, ended or replaced), a new Live finds out again.
        if (timer) missing = false
        clearInterval(timer)
        timer = undefined

        return
      }
      if (timer) return
      timer = setInterval(() => void ask(), options.waitMs ?? WAIT_MS)
      timer.unref?.()
    },
  }
}
