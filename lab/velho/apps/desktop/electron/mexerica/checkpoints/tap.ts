// The round as it passes through this computer (MEP-1305). The socket an agent's transport
// opens is wrapped where `connectRuntime` makes it, so the tunnel itself is untouched. Only a
// `session/prompt` that names its round and the reply with the same id are read. Like the
// project transport, nothing waits on another frame: whatever comes next lets a held prompt go.
import { isInside } from '../../project-workspaces/paths.ts'

import { promptSession, replyId, roundOf, withNotice } from './frames.ts'
import { LIMITS } from './limits.ts'

import type { TurnMeta } from '../../../shared/mexerica/turn-undo.ts'
import type { SocketEvent, SocketLike } from '../../main/local-runtime/tunnel-streams.ts'
import type { BeginResult } from './engine.ts'
import type { Folder, TurnFlag, TurnInfo } from './types.ts'

export type TapEnv = {
  owner: () => string | null | undefined
  accept: (owner: string, workingDir: string) => Promise<Folder | null>
  begin: (folder: Folder, signal: AbortSignal) => Promise<BeginResult | null>
  end: (folder: Folder, begun: BeginResult, turn: TurnInfo, flags: TurnFlag[]) => Promise<unknown>
  limits?: Pick<typeof LIMITS, 'holdMs' | 'looseMs' | 'looseCheckMs'>
  /** Any prompt of any session: an undo running now stops. */
  onPrompt?: () => void
  /** What a conversation's next prompt tells the agent first, once. */
  notice?: (conversationId: string) => string | undefined
}

/** Whether openab still runs that session; `undefined` when it does not answer. */
export type SessionProbe = (sessionId: string) => Promise<boolean | undefined>

type Round = {
  sessionId: string
  requestId: number
  socket: object
  turn: TurnInfo
  folder?: Folder
  ready: Promise<BeginResult | null>
  abort: AbortController
  flags: Set<TurnFlag>
  timers: ReturnType<typeof setTimeout>[]
  done: boolean
}

export class TurnTracker {
  private readonly rounds = new Set<Round>()
  private readonly env: TapEnv
  private readonly limits: NonNullable<TapEnv['limits']>
  /** Rounds still settling, so a test or a sign-out can wait for them. */
  readonly settling = new Set<Promise<unknown>>()

  constructor(env: TapEnv) {
    this.env = env
    this.limits = env.limits ?? LIMITS
  }

  /** A round runs here now, a loose one included: the undo waits for it. */
  active(): boolean {
    return [...this.rounds].some((round) => !round.done)
  }

  /** Starts a round and resolves once its prompt may go: its copies are kept or the wait ran out. */
  start(socket: object, requestId: number, sessionId: string, meta: TurnMeta, workingDir: string) {
    this.prompted(sessionId)
    const owner = this.env.owner()
    const round: Round = {
      sessionId,
      requestId,
      socket,
      turn: { teamId: meta.teamId, sessionId: meta.sessionId, turnKey: meta.turnKey },
      abort: new AbortController(),
      flags: new Set(),
      timers: [],
      done: false,
      ready: Promise.resolve(null),
    }

    if (!owner || owner !== meta.owner) return
    round.ready = (async () => {
      const folder = await this.env.accept(owner, workingDir).catch(() => null)

      if (!folder || round.done) return null
      round.folder = folder
      for (const other of this.rounds) {
        if (other === round || other.done || !other.folder) continue
        const a = other.folder.root
        const b = folder.root

        if (a === b || isInside(a, b) || isInside(b, a)) {
          other.flags.add('overlapped')
          round.flags.add('overlapped')
        }
      }

      return this.env.begin(folder, round.abort.signal).catch(() => null)
    })()
    this.rounds.add(round)

    return round
  }

  /** The prompt went to the agent: copying stops, whatever is not kept yet stays without a copy. */
  release(round: Round) {
    round.abort.abort()
  }

  /** Another prompt of a session ends the round it left open. */
  prompted(sessionId: string) {
    this.env.onPrompt?.()
    for (const round of this.rounds) if (round.sessionId === sessionId) this.finish(round)
  }

  replied(socket: object, id: number) {
    for (const round of this.rounds)
      if (round.socket === socket && round.requestId === id) this.finish(round)
  }

  /**
   * The stream closed with no reply. The round goes on (the server resumes it on another
   * stream), so it ends once openab says the session stopped, at another prompt of the session,
   * or after the longest a round may take.
   */
  closed(socket: object, probe: SessionProbe) {
    for (const round of this.rounds) {
      if (round.socket !== socket || round.done) continue
      round.flags.add('loose')
      this.release(round)
      const check = () => {
        const timer = setTimeout(() => {
          void probe(round.sessionId)
            .catch(() => {})
            .then((running) => {
              if (round.done) return
              if (running === false) this.finish(round)
              else check()
            })
        }, this.limits.looseCheckMs)

        round.timers.push(timer)
      }

      check()
      round.timers.push(setTimeout(() => this.finish(round), this.limits.looseMs))
    }
  }

  /** Ends every round at once without keeping anything, as a sign-out does. */
  cancelAll() {
    for (const round of this.rounds) {
      round.done = true
      round.abort.abort()
      for (const timer of round.timers) clearTimeout(timer)
    }
    this.rounds.clear()
  }

  private finish(round: Round) {
    if (round.done) return
    round.done = true
    this.release(round)
    for (const timer of round.timers) clearTimeout(timer)
    const settle = round.ready
      .then((begun) => {
        if (begun && round.folder)
          return this.env.end(round.folder, begun, round.turn, [...round.flags])
      })
      .catch(() => {})
      .finally(() => {
        this.rounds.delete(round)
        this.settling.delete(settle)
      })

    this.settling.add(settle)
  }

  notice(conversationId: string) {
    return this.env.notice?.(conversationId)
  }

  get holdMs() {
    return this.limits.holdMs
  }
}

/** The transport socket the tunnel uses, with the rounds it carries followed. */
export function tapSocket(
  socket: SocketLike,
  tracker: TurnTracker,
  probe: SessionProbe,
): SocketLike {
  const self = {}
  let held: (() => void) | undefined
  let closed = false
  const close = () => {
    if (closed) return
    closed = true
    held?.()
    tracker.closed(self, probe)
  }

  socket.addEventListener('message', ({ data }: SocketEvent) => {
    if (typeof data !== 'string') return
    const id = replyId(data)

    if (id !== undefined) tracker.replied(self, id)
  })
  socket.addEventListener('close', close)

  return {
    get readyState() {
      return socket.readyState
    },
    send(data) {
      held?.()
      if (typeof data !== 'string') return socket.send(data)
      const request = roundOf(data)

      if (!request) {
        const sessionId = promptSession(data)

        if (sessionId) tracker.prompted(sessionId)

        return socket.send(data)
      }
      const { prompt } = request
      const note = prompt && tracker.notice(prompt.turn.sessionId)
      const plain = note ? withNotice(request.plain, note) : request.plain
      const round =
        prompt && tracker.start(self, prompt.id, prompt.sessionId, prompt.turn, prompt.workingDir)

      if (!round) return socket.send(plain)
      const go = () => {
        if (held !== go) return
        held = undefined
        clearTimeout(timer)
        tracker.release(round)
        if (socket.readyState === 1) socket.send(plain)
      }
      const timer = setTimeout(go, tracker.holdMs)

      held = go
      void round.ready.then(go, go)
    },
    close(code, reason) {
      close()
      socket.close(code, reason)
    },
    ...(socket.terminate
      ? {
          terminate() {
            close()
            socket.terminate?.()
          },
        }
      : {}),
    addEventListener(type, listener) {
      socket.addEventListener(type, listener)
    },
  }
}
