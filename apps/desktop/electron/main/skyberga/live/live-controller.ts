// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the file was at the limit; the caption lines add their wiring */
import { isDeepStrictEqual } from 'node:util'
import {
  isLiveCommand,
  isLiveErrorFor,
  isLiveStartReplyFor,
  isVoiceConnectionConfig,
  resolveLiveConfig,
} from '../../../../../../packages/skyberga/src/v1.4.ts'
import type {
  LiveAudioFacts,
  LiveCommandReply,
  LiveConfig,
  LiveError,
  LivePauseReason,
  LiveSnapshot,
  SkybergaGrant,
  VoiceConnectionConsent,
} from '../../../../../../packages/skyberga/src/v1.4.ts'

import {
  liveMediaFacts,
  makeLiveSnapshot,
  pauseError,
  sameScope,
  startError,
} from './live-snapshot.ts'
import type { Scope } from './live-snapshot.ts'
import { LiveAudioFault } from './live-audio.ts'
import { createCaptionHub } from './live-captions.ts'
import { connectMedia } from './live-media.ts'
import { createLiveMeter } from './live-meter.ts'
import type { Media, LiveOptions } from './live-media.ts'
import { LiveFault, refused } from './live-transport.ts'
import type { ToolReply } from './live-transport.ts'

type Stream = Media & {
  grant: SkybergaGrant
  provider: LiveConfig['provider']
  abort: AbortController
  tools: number
  /** Ends with the last step asked for, saying what the ones asked for with it may still do. */
  steps: Promise<Line>
}
/** After `unsure`, the focus may not be where the plan put it. After `failed`, nothing runs. */
type Line = 'clear' | 'unsure' | 'failed'
const MAX_QUEUED_TOOLS = 8
/**
 * Pauses after which the conversation of before is not taken up. Live comes back from
 * `screen_permission` with no click, so nothing there may lead the model to go on by itself.
 */
const FORGETS: readonly LivePauseReason[] = [
  'consent_revoked',
  'provider_disconnected',
  'screen_permission',
]
/** Live comes back from these by itself, as soon as the person is somewhere else. */
const LEAVES: readonly LivePauseReason[] = ['protected_app', 'secure_input']
/** The person has to be out for this long, so passing through a window opens no connection. */
const OUT_CHECKS = 4
const OUT_CHECK_MS = 250
const LOOK_AGAIN =
  'Live was paused and is back. A step from before the pause may or may not have happened. Look at the screen before any action. Never send or delete again what may already be done: if the screen does not tell, ask the person.'
const fail = (error: LiveError): LiveCommandReply => ({ ok: false, error })

export function createLiveController(options: LiveOptions) {
  const now = options.now ?? (() => performance.now())
  const listeners = new Set<(value: LiveSnapshot) => void>()
  const captions = createCaptionHub(
    (grant) => !!stream && isDeepStrictEqual(stream.grant, grant) && sameScope(scope, grant),
  )
  let scope: Scope | null = null
  let snapshot: LiveSnapshot | null = null
  let config: LiveConfig | null = null
  let stream: Stream | undefined
  let revision = 0
  let framesSent = 0
  let lastBargeInMs = 0
  let pause: LivePauseReason | null = null
  let muted = false
  /** The session's pause took Live off the air, so continuing the session puts it back. */
  let held = false
  let speaking = false
  let connecting = false
  /** How to take up the conversation after a pause. Kept in memory only, and never past the session. */
  let conversation: { handle: string; acted: boolean } | null = null
  /** The calls of this conversation, so one sent again after a pause does not run twice. */
  let calls = new Set<string>()
  const meter = createLiveMeter(now, options.capCents)
  let leaving: ReturnType<typeof setInterval> | undefined

  /** With the microphone muted and no screen there is nothing to put on the air. */
  const silent = () => muted && !config?.videoEnabled

  function publish() {
    if (!scope) return null
    snapshot = makeLiveSnapshot(
      scope,
      ++revision,
      config,
      { connecting, muted, speaking, pause, comesBack: held },
      { framesSent, lastBargeInMs, ...meter.metrics() },
    )
    for (const listener of listeners) listener(snapshot)

    return snapshot
  }

  function close() {
    const old = stream

    meter.land()
    stream = undefined
    speaking = false
    connecting = false
    if (!old) return
    const duplex = old.provider === 'gemini_duplex'

    clearInterval(old.timer)
    old.audio?.close()
    if (!duplex) old.abort.abort()
    old.clearVideo?.()
    old.transport?.close()
    if (duplex) old.abort.abort()
    if (old.tools) options.cancelTools(old.grant)
  }

  function suspend(reason: LivePauseReason) {
    if (!config || pause === reason) return false
    // A locked protected app is also a password field, and that is what pauses the session.
    // So does a connection lost there.
    const session =
      (pause === 'protected_app' && reason === 'secure_input') ||
      (pause && LEAVES.includes(pause) && reason === 'provider_disconnected')

    if (pause && reason !== 'consent_revoked' && pause !== 'mic_muted' && !session) return false
    pause = reason
    held = false
    const leaves = LEAVES.includes(reason)

    // With no click on the way back, nothing may lead the model to take up a step by itself.
    if (FORGETS.includes(reason) || (leaves && conversation?.acted)) conversation = null
    close()
    publish()
    if (leaves) comeBackAfter(reason)

    return true
  }

  function comeBackAfter(reason: LivePauseReason) {
    let out = 0

    clearInterval(leaving)
    leaving = setInterval(() => {
      const grant = options.grant()

      if (pause !== reason || !config) return clearInterval(leaving)
      out = grant && sameScope(scope, grant) && isOut(grant, config) ? out + 1 : 0
      if (out < OUT_CHECKS) return
      clearInterval(leaving)
      resume(reason)
    }, OUT_CHECK_MS)
    leaving.unref()
  }

  function isOut(grant: SkybergaGrant, selected: LiveConfig) {
    try {
      return options.blocked(grant, selected) === null
    } catch {
      return false
    }
  }

  function sync(next: Scope | null) {
    if (
      sameScope(scope, next) ||
      (scope && next && scope.sessionId === next.sessionId && next.generation < scope.generation)
    )
      return
    if (stream) suspend('window_lost')
    // A new generation may differ in what it allows, so it never resumes by itself.
    if (pause === 'mic_muted' || pause === 'screen_permission' || pause === 'protected_app')
      pause = 'window_lost'
    if (scope?.sessionId !== next?.sessionId) {
      config = null
      pause = null
      conversation = null
      held = false
      muted = false
      framesSent = 0
      lastBargeInMs = 0
      meter.reset()
    }
    scope = next
    if (next) publish()
    else snapshot = null
  }

  function check(active: Stream, selected: LiveConfig) {
    if (active !== stream || active.abort.signal.aborted) return false
    try {
      const reason = isDeepStrictEqual(options.grant(), active.grant)
        ? options.blocked(active.grant, selected)
        : 'window_lost'

      if (!reason) return true
      suspend(reason)
    } catch {
      suspend('consent_revoked')
    }

    return false
  }

  async function interrupt() {
    const active = stream

    if (!active) return
    if (!speaking) {
      if (active.tools) suspend('user_interrupted')

      return
    }
    const start = now()
    const flushed = active.audio?.interrupt()

    if (stream !== active) return
    active.transport?.interrupt()
    speaking = false
    if (stream === active) publish()
    await flushed
    if (stream === active && active.tools) suspend('user_interrupted')
    if (stream !== active || !sameScope(scope, active.grant) || !config) return
    lastBargeInMs = Math.max(0, now() - start)
    publish()
  }

  async function start(
    grant: SkybergaGrant,
    selected: LiveConfig,
    keepMuted = false,
    voiceConsent?: VoiceConnectionConsent,
  ): Promise<LiveCommandReply> {
    if (stream) return fail('live_policy_denied')
    if (options.consent && !options.consent(selected)) return fail('live_consent_revoked')
    const direct = isVoiceConnectionConfig(selected)

    if (direct && (!voiceConsent || !options.connectVoiceConnection))
      return fail('live_consent_revoked')
    if (!direct && voiceConsent) return fail('live_policy_denied')
    if (meter.reached(selected)) return fail('live_cost_cap')
    if (!pause || !isDeepStrictEqual(config, selected)) conversation = null
    config = selected
    pause = null
    held = false
    muted = keepMuted && muted
    connecting = true
    framesSent = 0
    lastBargeInMs = 0
    const active: Stream = {
      grant,
      provider: selected.provider,
      abort: new AbortController(),
      tools: 0,
      steps: Promise.resolve('clear'),
    }
    const signal = active.abort.signal
    const resumed = conversation
    const earlier = new Set(resumed ? calls : [])

    calls = new Set(earlier)

    stream = active
    const failure = () => fail(startError(sameScope(scope, grant), pause, selected))
    const admitted = (): LiveAudioFacts | null =>
      check(active, selected) ? liveMediaFacts(grant, selected) : null
    const air = () => meter.air(selected, (reason) => (reason ? suspend(reason) : publish()))

    publish()
    try {
      if (!check(active, selected)) return failure()
      if (options.ready) {
        const seen = await options.ready()

        if (!check(active, selected)) return failure()
        if (!seen) {
          suspend('window_lost')

          return failure()
        }
      }
      // Consent and protected-window changes also cancel a pending provider handshake.
      active.timer = setInterval(() => check(active, selected), 100)
      active.timer.unref()
      const activate = await connectMedia(active, selected, signal, {
        check: () => check(active, selected),
        current: () => active === stream,
        connect: direct
          ? (config, signal, events) =>
              options.connectVoiceConnection!(grant, config, voiceConsent!, signal, events)
          : options.connect,
        openAudio: options.openAudio,
        capture: (captureSignal) => options.capture(grant, captureSignal),
        admitted,
        snapshot: () => snapshot!,
        now,
        speaking: (value) => {
          if (stream !== active || speaking === value) return
          speaking = value
          publish()
        },
        interrupt: () => {
          // Speaking is how the question on the bar is answered, not a reason to stop.
          if (stream === active && !options.asking?.()) void interrupt()
        },
        pause: (reason) => {
          if (stream === active) suspend(reason)
        },
        caption: (speaker, text) => {
          if (stream !== active) return
          options.heard?.(speaker, text)
          captions.publish(grant, speaker, text)
        },
        connected: () => {
          if (selected.provider === 'gemini_duplex') air()
        },
        duplexUsage: (usage, final) => {
          if (stream !== active) return
          const reason = meter.duplexUsage(usage, final)

          if (reason) suspend(reason)
          else if (!final) publish()
        },
        frameSent: () => {
          if (stream !== active) return
          framesSent++
          publish()
        },
        muted: () => muted,
        previous: conversation?.handle,
        remember: (handle) => {
          if (stream !== active) return
          if (handle === null) earlier.clear()
          // The first handle may come together with the connection, before the model was told.
          const acted = active.tools > 0 || (connecting && !!conversation?.acted)

          conversation = handle === null ? null : { handle, acted }
        },
        tool: async (call) => {
          if (!snapshot?.broadcast.active || !check(active, selected)) return refused('live_paused')
          if (earlier.has(call.id)) return refused('unconfirmed')
          if (active.tools >= MAX_QUEUED_TOOLS) return refused('busy')
          const before = active.tools ? active.steps : Promise.resolve<Line>('clear')
          const action = (call.input as { action?: unknown } | null)?.action

          calls.add(call.id)
          active.tools++
          if (conversation) conversation.acted = true
          const step = before.then(async (line): Promise<ToolReply> => {
            try {
              if (!snapshot?.broadcast.active || !check(active, selected))
                return refused('live_paused')
              // Steps asked for together were planned on the screen before the failure. A key has no
              // target of its own: it goes wherever the focus is.
              if (line === 'failed' || (line === 'unsure' && action === 'keys'))
                return refused('busy')
              const outcome = await options.tool(snapshot, grant, call, signal)

              return outcome.ok && !check(active, selected) ? refused('live_paused') : outcome
            } finally {
              active.tools--
            }
          })

          // A step that was sent but not confirmed only holds the keys behind it: the other steps
          // find their own target first. Typing holds them all, because half a text must not be
          // sent by the step behind. Scrolling the window leaves the focus alone, and keys asked for
          // one after another are one sequence.
          active.steps = Promise.all([before, step]).then(
            ([line, outcome]): Line => {
              if (outcome.ok) return line
              if (outcome.reason !== 'unconfirmed' || action === 'type') return 'failed'

              return action === 'keys' || action === 'window_scroll' ? line : 'unsure'
            },
            () => 'failed',
          )

          return step
        },
      })

      if (!activate || !check(active, selected)) return failure()
      clearInterval(active.timer)
      activate()
      if (stream !== active) return failure()
      connecting = false
      const value = publish()!

      if (stream !== active) return failure()
      // Closing the stream lands the meter, so a tick always belongs to this stream.
      if (selected.provider !== 'gemini_duplex') air()
      if (stream === active && resumed && conversation?.acted) active.transport?.tell?.(LOOK_AGAIN)

      return stream === active ? { ok: true, snapshot: value } : failure()
    } catch (error) {
      if (stream !== active) return failure()
      const code =
        error instanceof LiveFault && isLiveErrorFor(selected, error.code)
          ? error.code
          : 'live_comm_error'

      if (error instanceof LiveAudioFault) suspend(error.reason)
      else if (code === 'live_mic_permission_denied') suspend('mic_permission')
      else if (code.endsWith('_disconnected')) suspend('provider_disconnected')
      else {
        config = null
        conversation = null
        close()
        publish()
      }

      return fail(code)
    }
  }

  /** Goes on by itself only after this pause, with the config, session and mute it had. */
  function resume(reason: LivePauseReason) {
    const grant = options.grant()

    if (
      pause !== reason ||
      !config ||
      isVoiceConnectionConfig(config) ||
      stream ||
      !grant ||
      !sameScope(scope, grant)
    )
      return
    if (options.consent && !options.consent(config)) {
      pause = 'consent_revoked'
      conversation = null
    } else if (meter.reached(config)) pause = 'cost_cap'
    else if (silent()) pause = 'mic_muted'
    else return void start(grant, config, true)
    publish()
  }

  return {
    sync,
    recheck: () => {
      if (stream && config) check(stream, config)
      else if (config && options.consent?.(config) === false) conversation = null
    },
    resume,
    /**
     * The session's pause is what holds Live now, unless Live had stopped for a reason of its own
     * and only took the session with it. A saved Voice connection asks for a click.
     */
    hold(took: boolean) {
      if (!pause || !config || isVoiceConnectionConfig(config) || held) return
      if (!took && pause !== 'user_interrupted') return
      held = true
      publish()
    },
    /** The session goes on: so does Live, if that pause is what held it. */
    release() {
      if (!held || !pause) return
      held = false
      resume(pause)
    },
    suspend,
    interrupt,
    /** Says something to the model on the air. False when Live is off, or cannot act. */
    tell(text: string) {
      return (
        !!stream &&
        !connecting &&
        !!config &&
        check(stream, config) &&
        stream.transport?.tell?.(text) === true
      )
    },
    snapshot: () => snapshot,
    subscribe(listener: (snapshot: LiveSnapshot) => void) {
      listeners.add(listener)

      return () => listeners.delete(listener)
    },
    caption: { step: captions.step, subscribe: captions.subscribe },
    mintFor(grant: SkybergaGrant, selected: LiveConfig) {
      return (
        !!stream &&
        connecting &&
        isDeepStrictEqual(stream.grant, grant) &&
        isDeepStrictEqual(config, resolveLiveConfig(selected)) &&
        check(stream, selected)
      )
    },
    admitsVoiceOffer(request: Scope, selected: LiveConfig) {
      const grant = options.grant()

      return grant &&
        sameScope(request, scope) &&
        sameScope(request, grant) &&
        !stream &&
        isVoiceConnectionConfig(selected) &&
        options.consent?.(selected) &&
        !options.blocked(grant, selected) &&
        !meter.reached(selected)
        ? grant
        : null
    },
    voiceStreamFor(grant: SkybergaGrant, selected: LiveConfig) {
      return (
        !!stream &&
        isVoiceConnectionConfig(config) &&
        isDeepStrictEqual(stream.grant, grant) &&
        isDeepStrictEqual(config, resolveLiveConfig(selected)) &&
        check(stream, selected)
      )
    },
    async command(command: unknown): Promise<LiveCommandReply> {
      if (!isLiveCommand(command)) return fail('live_policy_denied')
      if (!sameScope(command, scope)) return fail('live_stale_generation')
      const grant = options.grant()

      if (command.type === 'startLive') {
        if (!grant || !sameScope(command, grant)) return fail('live_stale_generation')
        const selected = resolveLiveConfig(command.config)!
        const keepMuted = pause !== null && isDeepStrictEqual(config, selected)

        if (keepMuted && muted && !selected.videoEnabled) return fail(pauseError(pause))
        const result = await start(grant, selected, keepMuted, command.voiceConnectionConsent)

        return isLiveStartReplyFor(command, result) ? result : fail('live_comm_error')
      }
      if (command.type === 'stopLive') {
        config = null
        pause = null
        conversation = null
        held = false
        close()
      } else if (command.type === 'raiseCap') {
        if (!config || !meter.raise(command.capMicroUsd)) return fail('live_policy_denied')
        // Stopped at the old cap, it goes on; a saved Voice connection still asks for its click.
        if (pause === 'cost_cap') {
          pause = 'user_interrupted'
          resume(pause)
        }
      } else if (command.type === 'bargeIn') await interrupt()
      else if (
        command.type === 'unmuteMic' &&
        pause === 'mic_muted' &&
        config &&
        grant &&
        sameScope(command, grant)
      )
        return start(grant, config, false, command.voiceConnectionConsent)
      else {
        const active = stream

        if (
          connecting ||
          !active ||
          !(active.audio || active.transport?.directAudio) ||
          !config ||
          !check(active, config)
        )
          return fail(pauseError(pause))
        muted = command.type === 'muteMic'
        if (muted && !config.videoEnabled) suspend('mic_muted')
        else {
          active.audio?.mute(muted)
          if (active !== stream) return fail(pauseError(pause))
          if (muted) active.transport?.mute()
        }
      }

      return sameScope(command, scope)
        ? { ok: true, snapshot: publish()! }
        : fail('live_stale_generation')
    },
    dispose() {
      clearInterval(leaving)
      close()
      scope = null
      snapshot = null
      config = null
      conversation = null
      listeners.clear()
      captions.clear()
    },
  }
}
