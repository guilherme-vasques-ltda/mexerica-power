// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createQuickVoiceController } from './quick-voice.ts'
import { createFakeAsrEngine } from './voice/asr.ts'
import { encodePcm16Wav } from './voice/utterance.ts'

import type { QuickVoiceNotice, QuickVoicePhase, QuickVoiceTelemetry } from './quick-voice.ts'
import type { ActionRef } from './voice/veto.ts'

function makeSpeechWav(durationMs = 300, silenceTailMs = 800): Uint8Array {
  const sr = 16_000
  const speechCount = Math.floor((durationMs / 1000) * sr)
  const silenceCount = Math.floor((silenceTailMs / 1000) * sr)
  const samples = new Int16Array(speechCount + silenceCount)

  for (let i = 0; i < speechCount; i++) {
    samples[i] = Math.round(12_000 * Math.sin((2 * Math.PI * 440 * i) / sr))
  }

  return encodePcm16Wav(samples, sr)
}

function makeHarness(scriptedText: () => string) {
  const controls: string[] = []
  const instants: string[] = []
  const forwarded: { text: string; correction: boolean }[] = []
  const invalidated: string[] = []
  const notices: QuickVoiceNotice[] = []
  const phases: QuickVoicePhase[] = []
  const telemetry: QuickVoiceTelemetry[] = []
  const state = {
    flags: { quick: true, voiceLocalOnly: true, voiceContinuous: false, wakeWord: 'skyberga' },
    liveActive: false,
    executing: false,
    dispatched: [] as ActionRef[],
    pending: [] as ActionRef[],
  }
  const asr = createFakeAsrEngine({
    pauseMs: 350,
    silenceCloseMs: 650,
    transcribe: async () => scriptedText(),
  })
  const voice = createQuickVoiceController({
    asr,
    flags: () => state.flags,
    isLiveActive: () => state.liveActive,
    isExecuting: () => state.executing,
    getActionQueue: () => ({ dispatched: state.dispatched, pending: state.pending }),
    invalidatePendingActions: (ids) => {
      invalidated.push(...ids)
      state.pending = state.pending.filter((a) => !ids.includes(a.id))
    },
    onControl: (action) => {
      controls.push(action)
    },
    onInstant: async (text) => {
      instants.push(text)
      if (text === 'rola para baixo') return { handled: true, ok: true, intent: 'scroll' }

      return { handled: false }
    },
    onForwardText: (text, meta) => {
      forwarded.push({ text, correction: meta.correction })
    },
    onPhase: (p) => phases.push(p),
    onNotice: (n) => notices.push(n),
    onTelemetry: (e) => telemetry.push(e),
  })

  return {
    voice,
    asr,
    state,
    controls,
    instants,
    forwarded,
    invalidated,
    notices,
    phases,
    telemetry,
  }
}

test('partial transcripts never execute commands; final WAV replay executes instant/control without logging text', async () => {
  let phrase = 'rola para baixo'
  const h = makeHarness(() => phrase)

  await h.voice.start()
  assert.equal(h.voice.micOwner(), 'local')

  // Partial event during pause must NOT execute anything before silence closes.
  const partialOnlyWav = makeSpeechWav(300, 420)

  await h.asr.replayWav(partialOnlyWav)
  assert.equal(h.instants.length, 0)
  assert.equal(h.controls.length, 0)

  // Closing the utterance commits the final and runs the instant command.
  await h.voice.stop()
  assert.deepEqual(h.instants, ['rola para baixo'])

  // Local control ("para") runs locally on WAV replay.
  phrase = 'para'
  await h.voice.start()
  await h.asr.replayWav(makeSpeechWav(300, 800))
  assert.deepEqual(h.controls, ['pause'])

  // Privacy: telemetry never contains spoken words.
  const dumped = JSON.stringify(h.telemetry)

  assert.equal(dumped.includes('rola para baixo'), false)
  assert.equal(dumped.includes('para'), false)
  h.voice.dispose()
})

test('continuous mode requires wake word and mute stops all transcription/dispatch', async () => {
  let phrase = 'rola para baixo'
  const h = makeHarness(() => phrase)

  h.state.flags.voiceContinuous = true
  await h.voice.start()

  // Without wake word -> ignored.
  await h.asr.replayWav(makeSpeechWav(300, 800))
  assert.equal(h.instants.length, 0)

  // With wake word -> runs command.
  phrase = 'Skyberga, rola para baixo'
  await h.asr.replayWav(makeSpeechWav(300, 800))
  assert.deepEqual(h.instants, ['rola para baixo'])

  // Muting stops local mic and prevents dispatch.
  h.voice.setMuted(true)
  assert.equal(h.voice.phase(), 'muted')
  assert.equal(h.voice.micOwner(), 'none')
  assert.equal(await h.voice.start(), false)
  h.voice.dispose()
})

test('voiceLocalOnly disables Live; when Live is active and localOnly is off, single mic owner is Live', async () => {
  const h = makeHarness(() => 'rola para baixo')

  // voiceLocalOnly = true -> Live is not allowed.
  h.state.flags.voiceLocalOnly = true
  assert.equal(h.voice.isLiveAllowed(), false)

  // voiceLocalOnly = false + Live active -> Quick reuses Live, does NOT open second local mic.
  h.state.flags.voiceLocalOnly = false
  h.state.liveActive = true
  assert.equal(h.voice.isLiveAllowed(), true)
  assert.equal(await h.voice.start(), true)
  assert.equal(h.voice.micOwner(), 'live')

  await h.voice.ingestLiveTranscript('rola para baixo')
  assert.deepEqual(h.instants, ['rola para baixo'])
  h.voice.dispose()
})

test('correction freezes pending actions while reporting dispatched ones honestly, and barge-in pauses execution', async () => {
  let phrase = 'na verdade, clica em Cancelar'
  const h = makeHarness(() => phrase)

  h.state.dispatched = [{ id: 'done-1', label: 'Save' }]
  h.state.pending = [{ id: 'pend-1' }, { id: 'pend-2' }]
  await h.voice.start()
  await h.asr.replayWav(makeSpeechWav(300, 800))

  assert.deepEqual(h.invalidated, ['pend-1', 'pend-2'])
  assert.equal(h.state.dispatched.length, 1)
  assert.ok(
    h.notices.some(
      (n) => n.kind === 'already_dispatched' && n.dispatchedCount === 1 && n.invalidatedCount === 2,
    ),
  )
  assert.deepEqual(h.forwarded, [{ text: 'clica em Cancelar', correction: true }])

  // Speaking during active execution triggers barge-in pause ("Pausado: você falou").
  h.state.executing = true
  h.state.pending = [{ id: 'pend-3' }]
  phrase = 'espera um segundo'
  await h.asr.replayWav(makeSpeechWav(300, 420))
  assert.ok(h.controls.includes('pause'))
  assert.ok(h.notices.some((n) => n.kind === 'paused_user_spoke'))
  assert.ok(h.invalidated.includes('pend-3'))
  h.voice.dispose()
})
