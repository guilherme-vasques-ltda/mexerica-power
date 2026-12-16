import { useCallback, useEffect, useRef, useState } from 'react'

import { createLiveTracker, isNewerLive } from './live-tracker.ts'

import type {
  LiveCommand,
  LiveCommandReply,
  LiveConfig,
  LiveError,
  LiveSnapshot,
  SkybergaLiveFeed,
} from './live-bridge.ts'
import type { LiveTracker } from './live-tracker.ts'

/** A command main refused: its code, and the stream it was sent to. */
export type LiveRefusal = { error: LiveError; sessionId: string; config: LiveConfig | null }

type Kept = {
  /** The feed these values came from. Another feed starts from nothing. */
  feed: SkybergaLiveFeed | null
  snapshot: LiveSnapshot | null
  /** Main said something about Live this page could not read, and nothing newer since. */
  unknown: boolean
  refusal: LiveRefusal | null
  /** How many commands are still on their way. */
  pending: number
}

const NOTHING: Kept = { feed: null, snapshot: null, unknown: false, refusal: null, pending: 0 }
const lost = (): LiveCommandReply => ({ ok: false, error: 'live_comm_error' })

export type SkybergaLive = {
  snapshot: LiveSnapshot | null
  unknown: boolean
  /** The last command main refused, while the panel is still on the session it was sent to. */
  refused: LiveRefusal | null
  pending: boolean
  send: (command: LiveCommand) => Promise<LiveCommandReply>
  /** The person read the refusal. */
  dismiss: () => void
}

/**
 * The Live stream of a feed. It listens before it reads, keeps only words that move forward,
 * and weighs a read or a command's answer by when it was asked: a late one never puts an old
 * stream back on screen. What cannot be read is never taken as "off": it turns the state
 * unknown until main says something newer that can be read. With no feed there is no Live.
 */
export function useSkybergaLive(feed: SkybergaLiveFeed | undefined): SkybergaLive {
  const [state, setState] = useState<Kept>(NOTHING)
  const owner = useRef<{ feed: SkybergaLiveFeed; tracker: LiveTracker } | null>(null)
  const kept = feed !== undefined && state.feed === feed ? state : NOTHING

  useEffect(() => {
    if (!feed) return
    const tracker = createLiveTracker()
    const mine = () => owner.current?.tracker === tracker
    const patch = (change: (kept: Kept) => Partial<Kept>) => {
      // Once the panel closed or moved to another feed, this one has nothing more to say.
      if (!mine()) return
      setState((last) => {
        const base = last.feed === feed ? last : NOTHING

        return { ...base, ...change(base), feed }
      })
    }

    owner.current = { feed, tracker }
    const offSnapshot = feed.onSnapshot((next) => {
      // A stale push is readable but says nothing new: it does not lift an unknown state.
      const fresh = isNewerLive(tracker.current(), next)
      const now = tracker.push(next)

      patch((last) => ({ snapshot: now, unknown: fresh ? false : last.unknown }))
    })
    const offUnreadable = feed.onUnreadable(() => patch(() => ({ unknown: true })))
    const read = tracker.ask()

    feed.getSnapshot().then(
      (next) => patch(() => ({ snapshot: read.answer(next) })),
      // A first read that fails or cannot be read leaves the state unknown, unless main has
      // already pushed something this page could read.
      () => patch((last) => ({ unknown: read.stillNewest() ? true : last.unknown })),
    )

    return () => {
      owner.current = null
      offSnapshot()
      offUnreadable()
    }
  }, [feed])

  const send = useCallback(
    async (command: LiveCommand): Promise<LiveCommandReply> => {
      const held = owner.current
      const tracker = held !== null && held.feed === feed ? held.tracker : null

      if (!feed || !tracker) return lost()
      const asked = tracker.ask(command.sessionId)
      const stay = (change: (kept: Kept) => Partial<Kept>) => {
        // The answer belongs to the panel that asked: not to a closed one, nor to another feed.
        if (owner.current?.tracker !== tracker) return
        setState((last) => (last.feed === feed ? { ...last, ...change(last) } : last))
      }

      stay((last) => ({ pending: last.pending + 1, refusal: null }))
      const reply = await feed.command(command).catch(lost)
      const done = (last: Kept) => ({ pending: Math.max(0, last.pending - 1) })

      if (reply.ok) {
        // Only an answer that says something newer than what is kept lifts an unknown state.
        const fresh = isNewerLive(tracker.current(), reply.snapshot)
        const now = asked.answer(reply.snapshot)

        stay((last) => ({
          ...done(last),
          snapshot: now,
          unknown: fresh && now === reply.snapshot ? false : last.unknown,
        }))
      } else {
        const config =
          command.type === 'startLive' ? command.config : (tracker.current()?.config ?? null)

        stay((last) => ({
          ...done(last),
          refusal: { error: reply.error, sessionId: command.sessionId, config },
        }))
      }

      return reply
    },
    [feed],
  )
  const dismiss = useCallback(() => {
    setState((last) => (last.refusal ? { ...last, refusal: null } : last))
  }, [])
  // A refusal is about the session it was sent to. Once the panel shows another, it is old news.
  const stale = kept.snapshot !== null && kept.refusal?.sessionId !== kept.snapshot.sessionId

  return {
    snapshot: kept.snapshot,
    unknown: kept.unknown,
    refused: stale ? null : kept.refusal,
    pending: kept.pending > 0,
    send,
    dismiss,
  }
}
