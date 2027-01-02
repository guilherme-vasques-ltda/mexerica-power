// The composer holds the text and the model picker, the notice sits in the transcript:
// this is where they meet, one entry per conversation (MEP-1796).
import { useEffect, useRef, useSyncExternalStore } from 'react'

import type { AgentMessageMention } from '../../api/agent-types'

export type StopAndSwitch = (messageId: string, mentions?: AgentMessageMention[]) => void

const exits = new Map<string, StopAndSwitch>()
/** Waits the person chose to sit through; each answer has its own. */
const kept = new Set<string>()
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

const changed = () => listeners.forEach((listener) => listener())

export function offerStopAndSwitch(sessionId: string, exit: StopAndSwitch): () => void {
  exits.set(sessionId, exit)
  changed()

  return () => {
    if (exits.get(sessionId) !== exit) return
    exits.delete(sessionId)
    changed()
  }
}

export function useStopAndSwitch(sessionId: string): StopAndSwitch | undefined {
  return useSyncExternalStore(subscribe, () => exits.get(sessionId))
}

export function keepWaiting(turnKey: string): void {
  kept.add(turnKey)
  changed()
}

export function useKeptWaiting(turnKey: string): boolean {
  return useSyncExternalStore(subscribe, () => kept.has(turnKey))
}

/**
 * The composer's side: stop the turn, take the message back and, once the server
 * has let go of it, open the model picker. Nothing is sent again by itself.
 */
export function useOfferStopAndSwitch({
  sessionId,
  canSwitch,
  takeBack,
  openModels,
}: {
  sessionId: string | undefined
  canSwitch: boolean
  takeBack: (messageId: string, mentions?: AgentMessageMention[]) => Promise<boolean>
  openModels: () => void
}) {
  const latest = useRef({ sessionId, takeBack, openModels })

  useEffect(() => {
    latest.current = { sessionId, takeBack, openModels }
  })

  useEffect(() => {
    if (!sessionId || !canSwitch) return

    return offerStopAndSwitch(sessionId, (messageId, mentions) => {
      void latest.current.takeBack(messageId, mentions).then((taken) => {
        // The wait can take seconds; never open the picker of another conversation.
        if (taken && latest.current.sessionId === sessionId) latest.current.openModels()
      })
    })
  }, [sessionId, canSwitch])
}
