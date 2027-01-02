// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 333] -- The three ways of opening one microphone stay together. */
// The panel's voice on this Mac: one microphone, three ways of opening it. Holding the button is one
// take, pointing is another, and with the wake word on the microphone waits in between. Whoever
// opened it says where the words go: commands happen right away, the rest is the person's text.
import { createQuickVoiceController } from './quick-voice.ts'

import { parseLocalVoiceControl } from './voice/control.ts'
import { withoutFillers } from './voice/fillers.ts'
import { paceOf } from './scroll-words.ts'
import { createVoiceTurn } from './voice/turn.ts'

import type { PanelVoiceOptions } from './panel-voice-types.ts'
import type { VoiceErrorCode } from '../../../../../../packages/skyberga/src/quick.ts'

/** After macOS closes the microphone for a password field, the wake word waits this long. */
const WAKE_RETRY_MS = 2000

/** After an answer, this long to go on without the name. */
const FOLLOW_MS = 8000

type Mode = 'hold' | 'point' | 'wake'
/** `asked`: the question in view when the button was pressed. */
type Take = { mode: Mode; session: string; ending: boolean; words: string; asked: string | null }
/** `early`: the button was still held, so the recognizer finished before the person did. */
type Speaker = Take & { early: boolean }

export function createPanelVoice(options: PanelVoiceOptions) {
  let take: Take | null = null
  /** Who was speaking when the words were finished: they may arrive after the take is over. */
  let speaker: Speaker | null = null
  let pointed = false
  let waiting = false
  let phase: 'idle' | 'recording' | 'transcribing' = 'idle'
  /** The session whose wake word cannot work, so it is not tried again at every change. */
  let wakeless: string | null = null
  let retry: ReturnType<typeof setTimeout> | undefined
  let disposed = false
  let stopHeard = false
  /** macOS said no to what the last take needed. */
  let denied: 'microphone' | 'speech' | null = null

  const settings = () => options.settings()
  const allowed = () => settings().quick.enabled && settings().quick.voiceLocal
  const quiet = (on: boolean) => options.quiet?.(on && settings().quick.quietMusic)
  const here = (of: Take | null) => of !== null && options.session()?.id === of.session

  const offSpeaker = options.asr.onEvent((event) => {
    if (event.type === 'ready') denied = null
    if (event.type === 'level') return
    if (event.type === 'final')
      speaker = take && { ...take, early: take.mode === 'hold' && !take.ending }
    // Waiting for the name, only a request turns the sound down, not any voice nearby.
    if (take?.mode !== 'wake') return
    if (event.type === 'final') return quiet(!event.text && !!event.alone && voice.named())
    if (event.type === 'partial' && voice.called(event.text)) {
      quiet(true)
      turn.heard(true)
      options.onCalled?.()
    }
  })

  /** Nothing acts on half of a request: it fills the box, for the person to check and send. */
  function review(text: string, unsure = true) {
    const by = speaker

    if (!by || !here(by)) return
    options.used()
    if (by.mode === 'point') return options.show({ type: 'question', text })
    options.show({ type: 'transcript', text })
    options.show({
      type: 'notice',
      code: by.mode === 'wake' && !unsure ? 'request_too_long' : 'request_unsure',
    })
  }

  /** "Stop" alone pauses the work in course: only with the microphone already open for the name. */
  const hearsStop = () =>
    waiting &&
    !options.liveOn() &&
    options.work.activity().step !== null &&
    !options.work.paused() &&
    /^(?:en|pt)\b/i.test(options.locale())

  function tellStop() {
    if (hearsStop() === stopHeard) return
    stopHeard = !stopHeard
    options.onHearsStop?.()
  }

  const voice = createQuickVoiceController({
    asr: options.asr,
    flags: () => ({
      quick: allowed(),
      voiceLocalOnly: true,
      voiceContinuous: take?.mode === 'wake',
      wakeWord: settings().quick.wakeWord,
      words: settings().quick.words,
    }),
    isLiveActive: options.liveOn,
    // Each request is one step here: there is no queue to pause or to correct yet.
    isExecuting: () => false,
    getActionQueue: () => ({ dispatched: [], pending: [] }),
    invalidatePendingActions: () => {},
    onControl: async (action) => {
      if (!here(speaker)) return
      options.used()

      return options.control(action)
    },
    onInstant: async (text) => {
      const by = speaker

      if (!by || !here(by) || by.mode === 'point' || by.early) return { handled: false }
      const result = await options.instant(text)

      if (result.handled && here(by)) {
        options.used()
        const code = result.ok ? result.notice : result.error

        if (code) options.show({ type: 'notice', code })
      }

      return result
    },
    answer(text) {
      const by = speaker

      if (!by || !here(by) || by.mode === 'point') return false

      return options.hold?.hear(text, by.early ? null : by.asked) === 'answered'
    },
    onForwardText: (text) => {
      const by = speaker

      if (!by || !here(by)) return
      if (by.early) return review(text)
      options.used()
      if (by.mode === 'point') options.show({ type: 'question', text })
      else options.send(text)
    },
    onWake: () => {
      if (here(speaker)) options.show({ type: 'heard' })
    },
    onMissed: () => {
      if (here(take)) options.show({ type: 'notice', code: 'request_missed' })
    },
    alone: (text) =>
      (waiting && !options.liveOn() && !!options.hold?.answers(text)) ||
      (hearsStop() &&
        (parseLocalVoiceControl(withoutFillers(text)) === 'pause' ||
          (options.work.activity().hold && paceOf(text) !== null))),
    onCut: review,
    onPhase: () => {
      tell()
      if (voice.phase() !== 'transcribing') turn.heard(false)
    },
    onNotice: (notice) => {
      if (notice.kind === 'error') failed(notice.code)
    },
    locale: options.locale,
  })

  const turn = createVoiceTurn({
    take: () => take,
    open: () => voice.phase() === 'listening' || voice.phase() === 'transcribing',
    until: () => voice.until(),
    reason: () => (retry ? 'password' : 'missing'),
    level: (on) => options.asr.level?.(on),
    changed: () => options.onTurn?.(),
  })

  /** Says the phase of the take, and whether the microphone is waiting for the wake word. */
  function tell() {
    const open = voice.phase() === 'listening' || voice.phase() === 'transcribing'
    const wake = open && take?.mode === 'wake'
    const next = !open || wake || !take ? 'idle' : take.ending ? 'transcribing' : 'recording'

    if (next !== phase) options.show({ type: 'phase', phase: next })
    phase = next
    if (!wake) quiet(next === 'recording')
    if (wake !== waiting) options.show({ type: 'wake', on: wake })
    waiting = wake
    tellStop()
    turn.tell()
  }

  function failed(code: VoiceErrorCode) {
    const lost = take

    take = null
    if (code === 'voice_permission_denied')
      denied = options.microphone.granted() ? 'speech' : 'microphone'
    tell()
    if (!lost) return
    if (lost.mode === 'wake' && code === 'voice_unavailable') {
      clearTimeout(retry)
      retry = setTimeout(() => {
        retry = undefined
        refresh()
      }, options.wakeRetryMs ?? WAKE_RETRY_MS)

      return
    }
    if (lost.mode === 'wake') wakeless = lost.session
    // Pointing never asked for the microphone, so it does not complain about it either.
    if (lost.mode !== 'point') options.show({ type: 'notice', code })
    refresh()
  }

  function close() {
    take = null
    voice.cancel()
    tell()
  }

  async function open(mode: Mode) {
    const session = options.session()

    if (!session) return
    close()
    clearTimeout(retry)
    retry = undefined
    const words = String(settings().quick.words)
    const asked = mode === 'hold' ? (options.hold?.inView() ?? null) : null
    const next: Take = { mode, session: session.id, ending: false, words, asked }

    take = next
    const heard =
      options.microphone.granted() ||
      (mode !== 'point' && (await options.microphone.ask().catch(() => false)))

    if (take !== next) return
    if (!heard) return failed('voice_permission_denied')
    await voice.start(mode !== 'point')
  }

  async function end() {
    const ending = take

    if (!ending || ending.ending) return
    ending.ending = true
    tell()
    await voice.stop()
    if (take !== ending) return
    take = null
    tell()
    refresh()
  }

  function follow() {
    if (disposed) return
    const session = options.session()
    const free = session !== null && allowed() && !options.liveOn()

    if (!session || session.id !== wakeless) wakeless = null
    if (take && (!free || take.session !== session.id)) close()
    if (!free) return
    const { quick, listenWhilePointing } = settings()

    if (take?.mode === 'wake' && !quick.voiceContinuous) close()
    if (!session.pointing) {
      pointed = false
      if (take?.mode === 'point') return void end()
    } else if (!pointed) {
      pointed = true
      if (listenWhilePointing && take?.mode !== 'hold' && options.microphone.granted())
        return void open('point')
    }
    if (!take && !session.pointing && quick.voiceContinuous && !wakeless && !retry)
      void open('wake')
  }

  /** Follows the session, the settings, the work and Live: called whenever one of them changed. */
  function refresh() {
    follow()
    tellStop()
  }

  const offWork = options.work.onActivity(refresh)

  return {
    refresh,
    hearsStop,
    turn: () => ({ ...turn.read(), missing: denied }),
    /** The person is talking, or called it by its name and is about to. */
    theirs() {
      const { turn: whose, until } = turn.read()

      return whose !== null && (until === null || voice.named())
    },
    /** The person changed a setting: what could not work before may work now. */
    changed() {
      wakeless = null
      // The microphone waiting for the name opens again, to learn the words the person changed.
      if (take?.mode === 'wake' && take.words !== String(settings().quick.words)) close()
      refresh()
    },
    /** Skyberga finished answering what was said: the person may go on without the name. */
    answered() {
      if (!waiting || voice.named()) return
      voice.follow(FOLLOW_MS)
      turn.tell()
    },
    /** The panel's microphone button. False hands it to the voice of the conversation. */
    request(type: 'startVoice' | 'stopVoice' | 'cancelVoice'): boolean {
      if (type === 'startVoice') {
        if (!allowed()) return false
        if (!options.liveOn()) void open('hold')

        return true
      }
      if (take?.mode !== 'hold') return allowed()
      if (type === 'stopVoice') void end()
      else {
        close()
        refresh()
      }

      return true
    },
    dispose() {
      disposed = true
      quiet(false)
      clearTimeout(retry)
      turn.dispose()
      take = null
      voice.dispose()
      offSpeaker()
      offWork()
    },
  }
}
