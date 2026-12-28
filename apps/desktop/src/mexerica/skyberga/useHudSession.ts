import { useCallback, useEffect, useRef, useState } from 'react'

import { scopeOf } from './bridge.ts'
import { useSkybergaSession } from './useSkybergaSession.ts'

import type { CommandReply, SessionCommand, SkybergaBridge } from './bridge.ts'
import type { SkybergaMode } from './mode.ts'

type Scope = ReturnType<typeof scopeOf>

/**
 * The live session and the commands a panel sends about it. Every command carries the session
 * and generation on screen at the click, so it can only ever be about what the person saw.
 * Nothing here is sent on its own, except the one `start` a panel may ask for when it opens.
 */
export function useHudSession(bridge: SkybergaBridge, conversationId: string, autoStart = false) {
  const { snapshot, refused, ready, send } = useSkybergaSession(bridge)
  const [resuming, setResuming] = useState(false)
  const asked = useRef(false)

  // Once, and only after main said there is no session: a 409 here shows as what it is.
  useEffect(() => {
    if (!autoStart || !ready || snapshot || asked.current) return
    asked.current = true
    void send({ type: 'start', conversationId })
  }, [autoStart, ready, snapshot, send, conversationId])

  const scoped = useCallback(
    (build: (scope: Scope) => SessionCommand): Promise<CommandReply | null> =>
      snapshot ? send(build(scopeOf(snapshot))) : Promise.resolve(null),
    [snapshot, send],
  )

  return {
    snapshot,
    refused,
    ready,
    resuming,
    scoped,
    start: () => send({ type: 'start', conversationId }),
    stop: () => void scoped((scope) => ({ ...scope, type: 'stop' })),
    pause: () => void scoped((scope) => ({ ...scope, type: 'pause' })),
    resume: () => {
      setResuming(true)
      void scoped((scope) => ({ ...scope, type: 'resume' })).finally(() => setResuming(false))
    },
    setMode: (mode: SkybergaMode) => void scoped((scope) => ({ ...scope, type: 'setMode', mode })),
    /** Whether main took the answer. */
    answerApproval: async (decision: 'approve' | 'deny', ticketId: string) =>
      (await scoped((scope) => ({ ...scope, type: 'respondApproval', ticketId, decision })))?.ok ===
      true,
  }
}
