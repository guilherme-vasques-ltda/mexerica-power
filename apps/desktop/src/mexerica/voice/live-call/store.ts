import { useSyncExternalStore } from 'react'

import { openCallAudio } from './audio'
import { LiveCall } from './call'

import type { Pace } from '../../../../shared/mexerica/voice/bot-voice-areas'
import type { RelayCallRequest } from '../relay-contract'
import type { CallBridge, CallState } from './call'

const bridge: CallBridge = {
  start: (key, request) => window.api.mexericaLiveCallStart(key, request),
  send: (key, message) => window.api.mexericaLiveCallSend(key, message),
  hangup: (key) => window.api.mexericaLiveCallHangup(key),
  events: (listener) => window.api.onMexericaLiveCallEvent(listener),
}

/** One live call at a time across the window. */
let call: LiveCall | null = null
let state: CallState | null = null
let last: RelayCallRequest | null = null
let closing: Promise<void> | undefined
const listeners = new Set<() => void>()

const notify = () => {
  for (const listener of listeners) listener()
}

// Keep the server's closing call in view even after the banner is dismissed or a new call is queued.
function closeCurrent() {
  const closed = call?.end()

  if (!closed) return closing
  const joined = Promise.all([closing, closed]).then(() => {
    if (closing === joined) closing = undefined
  })

  closing = joined

  return joined
}

export const liveCalls = {
  start(request: RelayCallRequest, destination?: string) {
    const closed = closeCurrent()

    last = request
    const next = new LiveCall({
      request,
      destination,
      bridge,
      openAudio: openCallAudio,
      onChange: (changed) => {
        if (call !== next) return
        state = changed
        notify()
      },
    })

    call = next
    state = next.current
    notify()
    void Promise.resolve(closed).then(() => {
      if (call === next && state?.phase !== 'ended') void next.start()
    })
  },
  current: () => state,
  end(sessionId?: string) {
    if (!call || (sessionId && state?.sessionId !== sessionId)) return
    void closeCurrent()
  },
  /** Clears an ended call once the person has seen how it ended. */
  dismiss() {
    if (state?.phase !== 'ended') return
    call = null
    state = null
    notify()
  },
  /** The last call asked for, to place again once Google's terms are accepted. */
  lastRequest: () => last,
  setMuted(muted: boolean) {
    call?.setMuted(muted)
  },
  setPace(pace: Pace, applied: () => void) {
    call?.setPace(pace, applied)
  },
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

export function useLiveCallState(): CallState | null {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => null,
  )
}
