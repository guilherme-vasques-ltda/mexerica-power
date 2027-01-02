// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 377] -- One place decides who holds the microphone. */
// The voice on this Mac: wake word, mute, barge-in, one microphone with Live, and corrections.
import { isClosedCommand } from './voice/closed.ts'
import { actsInDoubt, beganAlone, maybeSaidNo } from './voice/doubt.ts'
import { withoutFillers } from './voice/fillers.ts'
import { parseWhere } from './where.ts'
import { evaluateVoiceUtterance, reconcileVoiceCorrection } from './voice/veto.ts'
import { createWakeWordGate, hintsFor } from './voice/wake.ts'

import type { VoiceErrorCode } from '../../../../../../packages/skyberga/src/quick.ts'
import type { QuickRunResult } from './quick-runner-types.ts'
import type { AsrEngine, AsrEvent } from './voice/asr.ts'
import type { LocalVoiceControlAction } from './voice/control.ts'
import type { ActionRef } from './voice/veto.ts'

export type QuickVoicePhase = 'idle' | 'listening' | 'transcribing' | 'muted'
export type MicOwner = 'none' | 'local' | 'live'

export type QuickVoiceNotice =
  | { kind: 'paused_user_spoke' }
  | { kind: 'already_dispatched'; dispatchedCount: number; invalidatedCount: number }
  | { kind: 'error'; code: VoiceErrorCode }

export type QuickVoiceTelemetry = {
  phase: QuickVoicePhase
  textLength: number
  earlyUsed: boolean
  micOwner: MicOwner
  outcome:
    | 'control'
    | 'instant'
    | 'forward'
    | 'correction'
    | 'vetoed'
    | 'wake_ignored'
    | 'muted'
    | 'barge_in'
}

export type QuickVoiceDeps = {
  asr: AsrEngine
  flags: () => {
    quick: boolean
    voiceLocalOnly: boolean
    voiceContinuous: boolean
    wakeWord: string
    words?: readonly string[]
  }
  isLiveActive: () => boolean
  isExecuting: () => boolean
  getActionQueue: () => { dispatched: readonly ActionRef[]; pending: readonly ActionRef[] }
  invalidatePendingActions: (ids: readonly string[]) => Promise<void> | void
  /** False when the word asked for nothing here, so it is part of the conversation. */
  onControl: (action: LocalVoiceControlAction) => Promise<boolean | void> | void
  onInstant: (text: string) => Promise<QuickRunResult>
  /** Takes the words as the answer to what the bar asks. */
  answer?: (text: string) => boolean
  onForwardText: (text: string, meta: { correction: boolean }) => Promise<void> | void
  onPhase?: (phase: QuickVoicePhase) => void
  onNotice?: (notice: QuickVoiceNotice) => void
  /** The wake word was heard: what the last request left to say is over. */
  onWake?: () => void
  /** The wake word was said alone, and no request came. */
  onMissed?: () => void
  /** Whether these words are taken now without the wake word. */
  alone?: (text: string) => boolean
  /** Only part of a request, cut or never heard to the end: nothing acts on it. `unsure`: a word may be missing. */
  onCut?: (text: string, unsure: boolean) => void
  onTelemetry?: (event: QuickVoiceTelemetry) => void
  locale?: () => string
  now?: () => number
}

export function createQuickVoiceController(deps: QuickVoiceDeps) {
  let phase: QuickVoicePhase = 'idle'
  let muted = false
  let micOwner: MicOwner = 'none'
  let active = false
  const wake = createWakeWordGate({
    now: deps.now,
    onMissed: () => deps.onMissed?.(),
    alone: deps.alone,
  })

  const setPhase = (next: QuickVoicePhase) => {
    if (phase === next) return
    phase = next
    deps.onPhase?.(next)
  }

  const log = (textLength: number, outcome: QuickVoiceTelemetry['outcome'], earlyUsed = false) => {
    deps.onTelemetry?.({ phase, textLength, earlyUsed, micOwner, outcome })
  }

  function handleBargeIn(): boolean {
    if (!deps.isExecuting()) return false
    const queue = deps.getActionQueue()
    const reconciled = reconcileVoiceCorrection(queue)

    if (reconciled.invalidatedPending.length > 0) {
      void deps.invalidatePendingActions(reconciled.invalidatedPending.map((a) => a.id))
    }
    void deps.onControl('pause')
    deps.onNotice?.({ kind: 'paused_user_spoke' })
    log(0, 'barge_in')

    return true
  }

  async function processFinalTranscript(
    rawText: string,
    source: 'local' | 'live',
    earlyUsed = false,
    cut = false,
    { alone = [], others = [] }: { alone?: readonly number[]; others?: readonly string[] } = {},
  ): Promise<void> {
    if (muted) {
      log(rawText.length, 'muted', earlyUsed)

      return
    }
    const flags = deps.flags()

    if (!flags.quick) return
    // Single privacy rule: while voiceLocalOnly is on, reject any Live audio source.
    if (source === 'live' && flags.voiceLocalOnly) {
      deps.onNotice?.({ kind: 'error', code: 'voice_local_unavailable' })

      return
    }

    let text = rawText.trim()
    const said = text

    if (!text) return wake.doubt(alone.length > 0)
    const lost = maybeSaidNo(others, text)
    const doubted = wake.doubted()

    wake.setWakeWord(flags.wakeWord)

    // Continuous mode requires wake word before opening a request (except stop/pause/cancel/clear after wake).
    if (flags.voiceContinuous && source === 'local') {
      const checked = wake.check(text, true)

      if (!checked.allowed) {
        log(text.length, 'wake_ignored', earlyUsed)

        return
      }
      deps.onWake?.()
      if (checked.armedOnly) {
        wake.doubt(lost || beganAlone(alone, said, ''))
        setPhase('listening')

        return
      }
      text = checked.stripped
    }
    if (cut) return deps.onCut?.(text, false)
    const inDoubt = lost || (doubted && text === said) || beganAlone(alone, said, text)

    if (inDoubt && !actsInDoubt(text)) return deps.onCut?.(text, true)
    if (deps.answer?.(text)) {
      log(text.length, 'control', earlyUsed)

      return
    }

    text = withoutFillers(text)
    const decision = evaluateVoiceUtterance(text)

    if (decision.kind === 'empty') return
    if (deps.isExecuting() && decision.kind !== 'local_control') handleBargeIn()
    if (decision.kind === 'local_control') {
      if (decision.action === 'stop' || decision.action === 'cancel') {
        const pendingIds = deps.getActionQueue().pending.map((a) => a.id)

        if (pendingIds.length > 0) await deps.invalidatePendingActions(pendingIds)
        if (decision.action === 'stop') wake.reset()
      }
      if ((await deps.onControl(decision.action)) === false) {
        await deps.onForwardText(text, { correction: false })
        log(text.length, 'forward', earlyUsed)

        return
      }
      log(text.length, 'control', earlyUsed)

      return
    }
    const queue = deps.getActionQueue()

    // With nothing sent and nothing waiting there is nothing to correct: the words stay whole.
    if (decision.kind === 'correction' && !queue.dispatched.length && !queue.pending.length) {
      await deps.onForwardText(text, { correction: false })
      log(text.length, 'forward', earlyUsed)

      return
    }
    if (decision.kind === 'correction') {
      const reconciled = reconcileVoiceCorrection(queue)

      if (reconciled.invalidatedPending.length > 0)
        await deps.invalidatePendingActions(reconciled.invalidatedPending.map((a) => a.id))
      if (reconciled.needsAlreadyDispatchedNotice) {
        deps.onNotice?.({
          kind: 'already_dispatched',
          dispatchedCount: reconciled.keptDispatched.length,
          invalidatedCount: reconciled.invalidatedPending.length,
        })
      }
      if (decision.strippedText) {
        const instant = await deps.onInstant(decision.strippedText)

        if (!instant.handled) await deps.onForwardText(decision.strippedText, { correction: true })
      }
      log(text.length, 'correction', earlyUsed)

      return
    }
    // "Onde está Salvar?" is a question this Mac may answer by pointing.
    if (decision.kind === 'vetoed' && !parseWhere(text)) {
      await deps.onForwardText(text, { correction: false })
      log(text.length, 'vetoed', earlyUsed)

      return
    }
    const direct = decision.kind === 'direct' ? decision.text : text
    const instant = await deps.onInstant(direct)

    if (instant.handled) {
      log(text.length, 'instant', earlyUsed)

      return
    }
    await deps.onForwardText(direct, { correction: false })
    log(text.length, 'forward', earlyUsed)
  }

  const offAsr = deps.asr.onEvent((event: AsrEvent) => {
    if (muted) return
    if (event.type === 'ready') {
      if (active) setPhase('listening')

      return
    }
    if (event.type === 'partial') {
      wake.begin()
      if (deps.flags().voiceContinuous) {
        const asked = wake.peek(event.text)

        // The name alone is whole too: what comes after a pause is heard afresh, as the next request.
        if (asked === '' || (asked && isClosedCommand(withoutFillers(asked))))
          deps.asr.hurry?.(event.text)
      }
      // Safety rule: partial transcripts NEVER execute commands; they only trigger barge-in pause or UI phase.
      if (deps.isExecuting()) handleBargeIn()
      else setPhase('transcribing')

      return
    }
    if (event.type === 'final') {
      const { text, earlyUsed = false, cut = false } = event

      void processFinalTranscript(text, 'local', earlyUsed, cut, event).finally(() => {
        if (active && !muted) setPhase('listening')
      })

      return
    }
    if (event.type === 'error') {
      active = false
      wake.reset()
      micOwner = 'none'
      setPhase('idle')
      deps.onNotice?.({ kind: 'error', code: event.code })
    }
  })

  return {
    phase: () => phase,
    until: () => wake.until(),
    named: () => wake.named(),
    follow: (ms: number) => wake.follow(ms),
    called: (text: string) => wake.peek(text) !== null,
    micOwner: () => micOwner,
    isMuted: () => muted,
    isLiveAllowed: () => {
      const flags = deps.flags()

      return !(flags.quick && flags.voiceLocalOnly)
    },
    setMuted(next: boolean) {
      muted = next
      if (next) {
        wake.reset()
        if (micOwner === 'local') {
          deps.asr.cancel()
          micOwner = 'none'
        }
        setPhase('muted')
      } else {
        setPhase(active ? 'listening' : 'idle')
      }
    },
    /** `ask` lets macOS ask for speech recognition, which only a click of the person's does. */
    async start(ask = false): Promise<boolean> {
      const flags = deps.flags()

      if (!flags.quick) return false
      if (muted) {
        setPhase('muted')

        return false
      }
      // One microphone: while Live is on it is reused, unless only the voice on this Mac may listen.
      if (deps.isLiveActive() && !flags.voiceLocalOnly) {
        active = true
        micOwner = 'live'
        setPhase('listening')

        return true
      }
      active = true
      micOwner = 'local'
      const started = await deps.asr.start({
        locale: deps.locale?.() ?? 'pt-BR',
        onDeviceOnly: true,
        continuous: flags.voiceContinuous,
        ask,
        hints: hintsFor(flags),
      })

      if (!started) {
        active = false
        micOwner = 'none'
        setPhase('idle')
      }

      return started
    },
    async stop(): Promise<void> {
      active = false
      wake.reset()
      // What was said last is still being written when the microphone closes.
      if (micOwner === 'local') {
        setPhase('transcribing')
        await deps.asr.stop()
        // The next take may have opened the microphone while this one was still ending.
        if (active) return
      }
      micOwner = 'none'
      setPhase(muted ? 'muted' : 'idle')
    },
    cancel(): void {
      active = false
      wake.reset()
      if (micOwner === 'local') deps.asr.cancel()
      micOwner = 'none'
      setPhase(muted ? 'muted' : 'idle')
    },
    /** Accepts a final transcript routed from Live when Live is the single mic owner. */
    async ingestLiveTranscript(text: string): Promise<void> {
      if (!active || micOwner !== 'live') return
      await processFinalTranscript(text, 'live', false)
    },
    dispose(): void {
      active = false
      wake.reset()
      if (micOwner === 'local') deps.asr.cancel()
      micOwner = 'none'
      offAsr()
      setPhase('idle')
    },
  }
}
