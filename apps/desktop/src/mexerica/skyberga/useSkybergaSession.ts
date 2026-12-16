import { useCallback, useEffect, useRef, useState } from 'react'

import { createSessionTracker } from './session-tracker.ts'

import type {
  CommandError,
  CommandReply,
  SessionCommand,
  SessionSnapshot,
  SkybergaBridge,
} from './bridge.ts'
import type { SessionTracker } from './session-tracker.ts'

type Refusal = { error: CommandError; at: string }

type Live = {
  /** The bridge these values came from. Another bridge starts from nothing. */
  bridge: SkybergaBridge | null
  snapshot: SessionSnapshot | null
  refusal: Refusal | null
  ready: boolean
}

const NOTHING: Live = { bridge: null, snapshot: null, refusal: null, ready: false }

/** The values kept for `bridge` after a change: what another bridge left behind is dropped. */
function merged(kept: Live, bridge: SkybergaBridge, values: Partial<Live>): Live {
  return { ...(kept.bridge === bridge ? kept : NOTHING), ...values, bridge }
}

/** Which snapshot a refusal answered: once the session moves on, the refusal is old news. */
function moment(snapshot: SessionSnapshot | null): string {
  return snapshot
    ? `${snapshot.sessionId}/${String(snapshot.generation)}/${String(snapshot.revision)}`
    : ''
}

/**
 * The live session of a bridge. It listens before it reads, so no snapshot is lost in between,
 * and keeps only snapshots that move forward. What main pushes is the newest word: the first
 * read and the answer to a command are weighed by when they were asked, so one that arrives
 * late never replaces a session main pushed in the meantime, and a refusal is shown only if
 * the panel is still where the command was sent from. A command that fails to reach main
 * counts as a lost connection: the panel never assumes an action went through.
 */
export function useSkybergaSession(bridge: SkybergaBridge): {
  snapshot: SessionSnapshot | null
  /** The last command main refused, while the session is still where it was refused. */
  refused: CommandError | null
  /** The first read came back: a missing snapshot now means there is no session. */
  ready: boolean
  send: (command: SessionCommand) => Promise<CommandReply>
} {
  const [state, setState] = useState<Live>(NOTHING)
  const owner = useRef<{ bridge: SkybergaBridge; tracker: SessionTracker } | null>(null)
  const live = state.bridge === bridge ? state : NOTHING

  useEffect(() => {
    const tracker = createSessionTracker()
    const patch = (values: Partial<Live>) => {
      // Once the panel closed or moved to another bridge, this one has nothing more to say.
      if (owner.current?.tracker === tracker) setState((kept) => merged(kept, bridge, values))
    }

    owner.current = { bridge, tracker }
    const unsubscribe = bridge.onSnapshot((next) => patch({ snapshot: tracker.push(next) }))
    const read = tracker.ask()

    bridge.getSnapshot().then(
      (next) => patch({ snapshot: read.answer(next), ready: true }),
      // A read that fails leaves the panel with no session, which is what it shows.
      () => patch({ ready: true }),
    )

    return () => {
      owner.current = null
      unsubscribe()
    }
  }, [bridge])

  const send = useCallback(
    async (command: SessionCommand): Promise<CommandReply> => {
      const tracker = owner.current?.bridge === bridge ? owner.current.tracker : null
      const asked = tracker?.ask('sessionId' in command ? command.sessionId : undefined)
      const reply = await bridge
        .command(command)
        .catch((): CommandReply => ({ ok: false, error: 'comm_error' }))

      // The answer belongs to the panel that asked: not to a closed one, nor to another bridge.
      if (!tracker || !asked || owner.current?.tracker !== tracker) return reply
      const stay = (values: Partial<Live>) => setState((kept) => merged(kept, bridge, values))

      if (reply.ok) stay({ snapshot: asked.answer(reply.snapshot), refusal: null })
      // A refusal is about the session and generation it was sent under, and no other.
      else if (asked.stillThere())
        stay({ refusal: { error: reply.error, at: moment(tracker.current()) } })

      return reply
    },
    [bridge],
  )

  return {
    snapshot: live.snapshot,
    refused: live.refusal?.at === moment(live.snapshot) ? live.refusal.error : null,
    ready: live.ready,
    send,
  }
}
