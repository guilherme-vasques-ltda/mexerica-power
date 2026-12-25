// The Live side of the preload, read again before a component sees any of it. Live means a
// microphone and a screen leaving this Mac, so this side fails closed: a snapshot this page
// cannot read is never shown as live and never shown as off. It is reported as unreadable, and
// the panel then says it does not know. A reply this page cannot read is a lost connection.
import {
  isLiveCommand,
  isLiveCommandReply,
  isLiveSnapshot,
  isLiveStartReplyFor,
  isVoiceConnectionOffer,
  isVoiceConnectionScope,
} from '../../../../../packages/skyberga/src/v1.4.ts'
import { isLiveCaption } from '../../../../../packages/skyberga/src/v1.5.ts'

import type { LiveCaption } from '../../../../../packages/skyberga/src/v1.5.ts'
import type {
  LiveCommand,
  LiveCommandReply,
  LiveSnapshot,
  SkybergaLiveBridge,
} from '../../../../../packages/skyberga/src/v1.4.ts'

export type {
  LiveBargeInCause,
  LiveCommand,
  LiveCommandReply,
  LiveConfig,
  LiveCredentialSource,
  LiveError,
  LivePauseReason,
  LiveProvider,
  LiveSnapshot,
  SkybergaLiveBridge,
} from '../../../../../packages/skyberga/src/v1.4.ts'
export type { LiveCaption, LiveCaptionKind } from '../../../../../packages/skyberga/src/v1.5.ts'

/**
 * The Live bridge as the panel uses it. It is the contract's bridge after this side read it
 * again, with one more thing to hear: that main said something about Live this page could not
 * read.
 */
export type SkybergaLiveFeed = {
  /** Null when there is no session. Rejects when the answer cannot be read. */
  getSnapshot: () => Promise<LiveSnapshot | null>
  command: (command: LiveCommand) => Promise<LiveCommandReply>
  prepareVoiceConnection?: SkybergaLiveBridge['prepareVoiceConnection']
  onSnapshot: (listener: (snapshot: LiveSnapshot) => void) => () => void
  /** A push that is not a Live snapshot arrived: what is live is not known from here on. */
  onUnreadable: (listener: () => void) => () => void
  /**
   * One short line of what Live heard, said or is doing. A preload without it never calls the
   * listener, and the panel shows no line.
   */
  onCaption: (listener: (caption: LiveCaption) => void) => () => void
  /** Opens the System Settings list the pause asks for. A preload without it does nothing. */
  openScreenSettings: () => void
}

const LIVE = ['getSnapshot', 'command', 'onSnapshot'] as const
const UNREADABLE = 'Skyberga Live said something this page cannot read'
const lost = (): LiveCommandReply => ({ ok: false, error: 'live_comm_error' })

/** Whether the preload carries the whole Live bridge. Half of it counts as none. */
export function hasLiveBridge(value: unknown): value is SkybergaLiveBridge {
  if (typeof value !== 'object' || value === null) return false
  const named: Record<string, unknown> = { ...value }

  return LIVE.every((name) => typeof named[name] === 'function')
}

/** Main's answer to a command, read again: about that very command, or a lost connection. */
function readReply(command: LiveCommand, reply: unknown): LiveCommandReply {
  // A start must echo the provider, the credential and the media that were asked for. An
  // answer about anything else is not an answer to it.
  if (command.type === 'startLive') return isLiveStartReplyFor(command, reply) ? reply : lost()
  if (!isLiveCommandReply(reply)) return lost()

  // A snapshot of another session is not this command's answer.
  return reply.ok &&
    (reply.snapshot.sessionId !== command.sessionId ||
      reply.snapshot.generation !== command.generation)
    ? lost()
    : reply
}

export function guardLive(
  live: SkybergaLiveBridge &
    Partial<Pick<SkybergaLiveFeed, 'onUnreadable' | 'onCaption'>> & {
      openScreenSettings?: () => unknown
    },
): SkybergaLiveFeed {
  const deaf = new Set<() => void>()

  return {
    getSnapshot: async () => {
      const value: unknown = await live.getSnapshot()

      if (value === null) return null
      if (!isLiveSnapshot(value)) throw new TypeError(UNREADABLE)

      return value
    },
    command: async (command) => {
      // Only one of the closed commands ever leaves this page.
      if (!isLiveCommand(command)) return lost()
      try {
        return readReply(command, await live.command(command))
      } catch {
        // Not knowing is never a yes: the panel does not assume the command went through.
        return lost()
      }
    },
    ...(typeof live.prepareVoiceConnection === 'function' && {
      prepareVoiceConnection: async (scope) => {
        if (!isVoiceConnectionScope(scope)) return null
        try {
          const offer = await live.prepareVoiceConnection?.(scope)

          return isVoiceConnectionOffer(offer) ? offer : null
        } catch {
          return null
        }
      },
    }),
    onSnapshot: (listener) => {
      const off: unknown = live.onSnapshot((next: unknown) => {
        if (isLiveSnapshot(next)) listener(next)
        else for (const tell of deaf) tell()
      })

      return () => {
        if (typeof off === 'function') (off as () => void)()
      }
    },
    onCaption: (listener) => {
      if (typeof live.onCaption !== 'function') return () => undefined
      const off: unknown = live.onCaption((next: unknown) => {
        if (isLiveCaption(next)) listener(next)
      })

      return () => {
        if (typeof off === 'function') (off as () => void)()
      }
    },
    openScreenSettings: () => {
      if (typeof live.openScreenSettings === 'function')
        void Promise.resolve(live.openScreenSettings()).catch(() => undefined)
    },
    onUnreadable: (listener) => {
      const unsubscribe =
        typeof live.onUnreadable === 'function' ? live.onUnreadable(listener) : undefined

      deaf.add(listener)

      return () => {
        if (typeof unsubscribe === 'function') unsubscribe()
        deaf.delete(listener)
      }
    },
  }
}
