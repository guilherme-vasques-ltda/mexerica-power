// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/** A press counts for the click it makes, and for nothing that comes later. */
export const PRESS_MS = 250

/**
 * The last click the native guard saw the person make on the panel, kept for the request that was
 * waiting then. It is used once. The page only says that a button was pressed, which a program can
 * make it say; this says that a hand did it.
 */
export function createPersonPress(now: () => number = () => performance.now()) {
  let ticket: string | null = null
  let at: number | null = null
  let arrived: (() => void) | undefined

  function spend(): boolean {
    const fresh = at !== null && now() - at <= PRESS_MS

    at = null

    return fresh
  }

  return {
    about(next: string | null) {
      if (next === ticket) return
      ticket = next
      at = null
      arrived?.()
    },
    seen() {
      if (ticket === null) return
      at = now()
      arrived?.()
    },
    /** The guard and the page answer through different pipes, so the press may come second. */
    async take(id: string): Promise<boolean> {
      if (id !== ticket) return false
      if (spend()) return true
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, PRESS_MS)

        arrived = () => {
          clearTimeout(timer)
          resolve()
        }
      })
      arrived = undefined

      return id === ticket && spend()
    },
  }
}
