import { useSyncExternalStore } from 'react'

import { LiveCall } from './call.ts'

import type { CallOptions, CallState } from './call.ts'

/** One live call at a time across the window. */
let call: LiveCall | null = null
let state: CallState | null = null
const listeners = new Set<() => void>()

const notify = () => {
  for (const listener of listeners) listener()
}

export const liveCalls = {
  start(options: Omit<CallOptions, 'onChange'>) {
    call?.end()
    const next = new LiveCall({
      ...options,
      onChange: (changed) => {
        if (call !== next) return
        state = changed
        notify()
      },
    })

    call = next
    state = next.current
    notify()
    void next.start()
  },
  end(sessionId?: string) {
    if (!call || (sessionId && state?.sessionId !== sessionId)) return
    call.end()
  },
  /** Clears an ended call once the person has seen how it ended. */
  dismiss() {
    if (call && state && state.phase !== 'ended' && state.phase !== 'failed') return
    call = null
    state = null
    notify()
  },
  setMuted(muted: boolean) {
    call?.setMuted(muted)
  },
  conversationChanged(sessionId: string) {
    if (state?.sessionId === sessionId) call?.conversationChanged()
  },
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

export function useLiveCallState(): CallState | null {
  return useSyncExternalStore(subscribe, () => state)
}
