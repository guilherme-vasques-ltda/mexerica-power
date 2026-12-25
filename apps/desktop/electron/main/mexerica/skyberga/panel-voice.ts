// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The panel's voice on this Mac: one microphone, three ways of opening it. Holding the button is one
// take, pointing is another, and with the wake word on the microphone waits in between. Whoever
// opened it says where the words go: commands happen right away, the rest is the person's text.
import { createQuickVoiceController } from './quick-voice.ts'

import { parseLocalVoiceControl } from './voice/control.ts'
import { withoutFillers } from './voice/fillers.ts'
import { paceOf } from './scroll-words.ts'

import type { VoiceErrorCode } from '../../../../../../packages/skyberga/src/quick.ts'
import type { PanelVoiceUpdate } from './host-wire.ts'
import type { QuickRunResult } from './quick-runner-types.ts'
import type { SkybergaQuickSettings } from '../../../../src/mexerica/skyberga/quick-preferences.ts'
import type { AsrEngine } from './voice/asr.ts'
import type { LocalVoiceControlAction } from './voice/control.ts'
import type { SkybergaWork } from './work.ts'

/** After macOS closes the microphone for a password field, the wake word waits this long. */
const WAKE_RETRY_MS = 2000

type Mode = 'hold' | 'point' | 'wake'
type Take = { mode: Mode; session: string; ending: boolean }
/** `early`: the button was still held, so the recognizer finished before the person did. */
type Speaker = Take & { early: boolean }

export type PanelVoiceOptions = {
  asr: AsrEngine
  settings: () => {
    quick: Pick<SkybergaQuickSettings, 'enabled' | 'voiceLocal' | 'voiceContinuous' | 'wakeWord'>
    listenWhilePointing: boolean
  }
  session: () => { id: string; pointing: boolean } | null
  /** Live has the microphone while it is on. */
  liveOn: () => boolean
  microphone: { granted: () => boolean; ask: () => Promise<boolean> }
  control: (action: LocalVoiceControlAction) => Promise<boolean | void> | boolean | void
  instant: (text: string) => Promise<QuickRunResult> | QuickRunResult
  /** Sends what was said after the wake word, or with the button held, to the conversation. */
  send: (text: string) => void
  show: (update: PanelVoiceUpdate) => void
  used: () => void
  work: Pick<SkybergaWork, 'activity' | 'onActivity' | 'paused'>
  /** `hearsStop` changed. */
  onHearsStop?: () => void
  locale: () => string
  wakeRetryMs?: number
}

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

  const settings = () => options.settings()
  const allowed = () => settings().quick.enabled && settings().quick.voiceLocal
  const here = (of: Take | null) => of !== null && options.session()?.id === of.session

  const offSpeaker = options.asr.onEvent((event) => {
    if (event.type === 'final')
      speaker = take && { ...take, early: take.mode === 'hold' && !take.ending }
  })

  /** Nothing acts on half of a request: it fills the box, for the person to check and send. */
  function review(text: string) {
    const by = speaker

    if (!by || !here(by)) return
    options.used()
    if (by.mode === 'point') return options.show({ type: 'question', text })
    options.show({ type: 'transcript', text })
    options.show({
      type: 'notice',
      code: by.mode === 'wake' ? 'request_too_long' : 'request_unsure',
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
        if (!result.ok) options.show({ type: 'notice', code: result.error })
      }

      return result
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
      hearsStop() &&
      (parseLocalVoiceControl(withoutFillers(text)) === 'pause' ||
        (options.work.activity().hold && paceOf(text) !== null)),
    onCut: review,
    onPhase: () => tell(),
    onNotice: (notice) => {
      if (notice.kind === 'error') failed(notice.code)
    },
    locale: options.locale,
  })

  /** Says the phase of the take, and whether the microphone is waiting for the wake word. */
  function tell() {
    const open = voice.phase() === 'listening' || voice.phase() === 'transcribing'
    const wake = open && take?.mode === 'wake'
    const next = !open || wake || !take ? 'idle' : take.ending ? 'transcribing' : 'recording'

    if (next !== phase) options.show({ type: 'phase', phase: next })
    phase = next
    if (wake !== waiting) options.show({ type: 'wake', on: wake })
    waiting = wake
    tellStop()
  }

  function failed(code: VoiceErrorCode) {
    const lost = take

    take = null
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
    const next: Take = { mode, session: session.id, ending: false }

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
    /** The person changed a setting: what could not work before may work now. */
    changed() {
      wakeless = null
      refresh()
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
      clearTimeout(retry)
      take = null
      voice.dispose()
      offSpeaker()
      offWork()
    },
  }
}
