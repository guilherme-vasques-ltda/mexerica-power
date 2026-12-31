// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What one read of a window asks the driver for.
import type { WindowAddress } from './safety-gate.ts'

/** Turns one window's reads whole from here on, or with null back to short. */
export type LongReads = { readWhole: (window: WindowAddress | null) => void }

/**
 * Reads of one window at a time are whole, from when `readWhole` names it: every read comes through
 * here, the ones to act too. Elsewhere a read that was cut only has the start of its window.
 */
export function longReads<
  I extends { target: WindowAddress },
  P,
  S extends { cut?: true | 'start' },
>(
  read: (intent: I, signal: AbortSignal, probe: P | undefined, whole: boolean) => Promise<S | null>,
) {
  let long: WindowAddress | null = null
  const observe = async (intent: I, signal: AbortSignal, probe?: P) => {
    const whole = long?.appPid === intent.target.appPid && long.windowId === intent.target.windowId
    const state = await read(intent, signal, probe, whole)

    return state?.cut && !whole ? { ...state, cut: 'start' as const } : state
  }

  return Object.assign(observe, {
    readWhole(window: WindowAddress | null) {
      long = window
    },
  })
}

/**
 * Unless told, the driver stops at 250 elements and one second: around a hundred links into a page.
 * What is around a field can only be compared between readings that reach the end, so typing on a
 * long page asks for more, still with a ceiling: every read and the search in it take longer as
 * they grow.
 */
const WHOLE = { max_elements: 2500, timeout_ms: 3000 }

export const readArgs = ({ appPid, windowId }: WindowAddress, session: string, whole: boolean) => ({
  pid: appPid,
  window_id: windowId,
  session,
  tree_format: 'elements',
  include_screenshot: false,
  include_accessibility_tree: true,
  ...(whole && WHOLE),
})
