import { useSyncExternalStore } from 'react'

/** A call waiting for the person's answer to something the server announced. */
export type CallAsk = { sessionId: string; version: number; call: () => void }

/** One question at a time, kept outside React so the call can ask it from anywhere. */
export function createCallAsk() {
  let asking: CallAsk | null = null
  const listeners = new Set<() => void>()
  const set = (next: CallAsk | null) => {
    asking = next
    for (const listener of listeners) listener()
  }
  const useAsk = () =>
    useSyncExternalStore(
      (listener) => {
        listeners.add(listener)

        return () => listeners.delete(listener)
      },
      () => asking,
      () => null,
    )

  return { set, close: () => set(null), use: useAsk }
}
