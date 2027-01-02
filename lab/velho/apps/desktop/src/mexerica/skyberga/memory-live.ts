// Live mode kept in memory, for demos and tests. The real stream is main's: it owns the
// microphone, the screen, the provider's connection and every interruption. This stand-in only
// moves the snapshot the way main would, so the panel can be seen and tried without any of it.
import {
  isLiveCommand,
  isLiveSnapshot,
  LIVE_BARGE_IN_BUDGET_MS,
  LIVE_CAP_STEP_CENTS,
} from '../../../../../packages/skyberga/src/v1.4.ts'

import type {
  LiveCommand,
  LiveCommandReply,
  LiveConfig,
  LiveError,
  LiveSnapshot,
  SkybergaLiveBridge,
} from '../../../../../packages/skyberga/src/v1.4.ts'
import type { LiveCaption } from '../../../../../packages/skyberga/src/v1.5.ts'

type Broadcast = LiveSnapshot['broadcast']
type Scope = { sessionId: string; generation: number }
/** A stream that exists: listening, speaking or paused. */
type Held = {
  snapshot: LiveSnapshot
  config: LiveConfig
  on: Exclude<Broadcast, { state: 'live_off' | 'live_connecting' }>
}

export type MemoryLiveOptions = {
  now?: () => number
  /** The session a first `startLive` belongs to, when there is no Live snapshot yet. */
  scope?: Scope
  /** Answers a command instead of the stand-in, as when main refuses. Undefined lets it run. */
  refuse?: (command: LiveCommand) => LiveError | undefined
}

export type MemoryLiveBridge = SkybergaLiveBridge & {
  current: () => LiveSnapshot | null
  /** What main would push next: any value, as a real preload could hand over anything. */
  publish: (next: unknown) => void
  /** A caption main would push next, as is. */
  caption: (next: unknown) => void
  onCaption: (listener: (caption: LiveCaption) => void) => () => void
}

const SILENT = { active: false, micLive: false, screenLive: false, speaking: false } as const
const fail = (error: LiveError): LiveCommandReply => ({ ok: false, error })
const done = (next: LiveSnapshot): LiveCommandReply => ({ ok: true, snapshot: next })

export function createMemoryLiveBridge(
  initial: LiveSnapshot | null = null,
  options: MemoryLiveOptions = {},
): MemoryLiveBridge {
  const now = options.now ?? Date.now
  const listeners = new Set<(snapshot: LiveSnapshot) => void>()
  const captions = new Set<(caption: LiveCaption) => void>()
  let snapshot = initial
  const tell = (next: unknown) => {
    for (const listener of listeners) (listener as (value: unknown) => void)(next)
  }

  /** The next snapshot of the stream, with what changed in it. */
  function move(config: LiveSnapshot['config'], broadcast: Broadcast, generation?: number) {
    const from = snapshot ?? { ...(options.scope ?? { sessionId: '', generation: 0 }), revision: 0 }

    snapshot = {
      sessionId: from.sessionId,
      generation: generation ?? from.generation,
      revision: from.revision + 1,
      updatedAt: now(),
      config,
      broadcast,
    }
    tell(snapshot)

    return snapshot
  }

  function start(config: LiveConfig) {
    const started = { bargeInBudgetMs: LIVE_BARGE_IN_BUDGET_MS, ...config }

    return move(started, {
      state: 'live_listening',
      active: true,
      micLive: started.voiceEnabled,
      screenLive: started.videoEnabled,
      speaking: false,
      pausedReason: null,
      provider: started.provider,
      framesSent: 0,
    })
  }

  function pause(
    stream: Held,
    pausedReason: 'mic_muted' | 'user_interrupted',
    generation?: number,
  ) {
    return move(
      stream.config,
      { ...SILENT, state: 'live_paused', pausedReason, provider: stream.config.provider },
      generation,
    )
  }

  function mute(stream: Held) {
    const { on } = stream

    if (on.state === 'live_paused') return stream.snapshot
    // With no screen going either, nothing is left on the air.
    if (!on.screenLive && on.state === 'live_listening') return pause(stream, 'mic_muted')

    return move(stream.config, { ...on, micLive: false })
  }

  function unmute(stream: Held): LiveCommandReply {
    const { config, on } = stream

    if (!config.voiceEnabled) return fail('live_policy_denied')
    if (on.state !== 'live_paused') return done(move(config, { ...on, micLive: true }))
    // Unmuting never lifts a pause that privacy asked for.
    if (on.pausedReason !== 'mic_muted') return fail('live_policy_denied')

    return done(
      move(config, {
        state: 'live_listening',
        active: true,
        micLive: true,
        screenLive: config.videoEnabled,
        speaking: false,
        pausedReason: null,
        provider: config.provider,
      }),
    )
  }

  /** The stream a command other than start and stop acts on, or null when there is none. */
  function held(): Held | null {
    const config = snapshot?.config
    const on = snapshot?.broadcast

    if (!snapshot || !config || !on) return null
    if (on.state === 'live_off' || on.state === 'live_connecting') return null

    return { snapshot, config, on }
  }

  function run(command: LiveCommand): LiveCommandReply {
    const place: Scope | null = snapshot ?? options.scope ?? null

    if (place?.sessionId !== command.sessionId || place.generation !== command.generation)
      return fail('live_stale_generation')
    if (command.type === 'startLive') return done(start(command.config))
    if (command.type === 'stopLive')
      return done(move(null, { ...SILENT, state: 'live_off', pausedReason: null, provider: null }))
    const stream = held()

    if (!stream) return fail('live_policy_denied')
    if (command.type === 'raiseCap') {
      if (command.capMicroUsd !== stream.on.capMicroUsd) return fail('live_policy_denied')

      return done(
        move(stream.config, {
          ...stream.on,
          capMicroUsd: command.capMicroUsd + LIVE_CAP_STEP_CENTS * 10_000,
        }),
      )
    }
    if (command.type === 'muteMic') return done(mute(stream))
    if (command.type === 'unmuteMic') return unmute(stream)

    // A command replies within its grant. Only the session can publish a new generation.
    return done(
      stream.on.state === 'live_speaking' ? pause(stream, 'user_interrupted') : stream.snapshot,
    )
  }

  return {
    current: () => snapshot,
    publish(next) {
      if (isLiveSnapshot(next)) snapshot = next
      tell(next)
    },
    caption(next) {
      for (const listener of captions) (listener as (value: unknown) => void)(next)
    },
    onCaption(listener) {
      captions.add(listener)

      return () => {
        captions.delete(listener)
      }
    },
    getSnapshot: () => Promise.resolve(snapshot),
    command(command) {
      if (!isLiveCommand(command))
        return Promise.resolve({ ok: false, error: 'live_policy_denied' })
      const refused = options.refuse?.(command)

      return Promise.resolve(refused ? fail(refused) : run(command))
    },
    onSnapshot(listener) {
      listeners.add(listener)

      return () => {
        listeners.delete(listener)
      }
    },
  }
}
