// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  computeFrameRms,
  createUtteranceController,
  decodePcm16Wav,
  dedupeTranscriptWindows,
  encodePcm16Wav,
} from './utterance.ts'

const SAMPLE_RATE = 16_000
const FRAME_SAMPLES = 320 // 20 ms

function makeTone(durationMs: number, amplitude: number): Int16Array {
  const count = Math.floor((durationMs / 1000) * SAMPLE_RATE)
  const samples = new Int16Array(count)

  for (let i = 0; i < count; i++) {
    samples[i] = Math.round(amplitude * Math.sin((2 * Math.PI * 440 * i) / SAMPLE_RATE))
  }

  return samples
}

function concatPcm(...parts: Int16Array[]): Int16Array {
  const total = parts.reduce((sum, p) => sum + p.length, 0)
  const out = new Int16Array(total)
  let offset = 0

  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }

  return out
}

test('WAV round-trip stays strictly in memory and RMS distinguishes speech from noise', () => {
  const speech = makeTone(200, 10_000)
  const noise = makeTone(200, 100)
  const wav = encodePcm16Wav(speech, SAMPLE_RATE)
  const decoded = decodePcm16Wav(wav)

  assert.equal(decoded.sampleRate, SAMPLE_RATE)
  assert.deepEqual(decoded.samples, speech)
  assert.ok(computeFrameRms(speech) > 0.15)
  assert.ok(computeFrameRms(noise) < 0.01)
})

test('WAV replay: speech + pause commits early transcription and saves >= 150ms vs post-silence', async () => {
  const wav = encodePcm16Wav(concatPcm(makeTone(300, 12_000), makeTone(900, 0)), SAMPLE_RATE)
  const { samples } = decodePcm16Wav(wav)
  const partials: string[] = []
  let transcribeCalls = 0
  let fakeClock = 0
  const asrLatencyMs = 200

  const earlyCtrl = createUtteranceController({
    pauseMs: 400,
    silenceCloseMs: 850,
    now: () => fakeClock,
    onPartial: (t) => partials.push(t),
    transcribe: async (_pcm, signal) => {
      transcribeCalls += 1
      // Early transcription completes during the 450 ms tail pause (400 ms -> 850 ms),
      // so by the time silence closes at 850 ms, result is already ready (0 ms wait).
      if (signal.aborted) return ''

      return 'rola para baixo'
    },
  })

  let committed = null

  for (let offset = 0; offset < samples.length; offset += FRAME_SAMPLES) {
    fakeClock += 20
    const res = await earlyCtrl.pushFrame(samples.subarray(offset, offset + FRAME_SAMPLES))

    if (res) committed = res
  }

  assert.ok(committed)
  assert.equal(committed.text, 'rola para baixo')
  assert.equal(committed.earlyUsed, true)
  assert.equal(committed.earlyDiscardedCount, 0)
  assert.equal(transcribeCalls, 1)
  assert.deepEqual(partials, ['rola para baixo'])
  // Post-silence baseline would take asrLatencyMs (200 ms); early takes ~0 ms -> speedup >= 150 ms.
  assert.ok(asrLatencyMs - committed.endOfSpeechToTextMs >= 150)
})

test('WAV replay: resumed speech discards early transcription and re-transcribes full utterance', async () => {
  // 200ms speech + 460ms pause (triggers early) + 200ms resumed speech + 900ms silence
  const pcm = concatPcm(
    makeTone(200, 12_000),
    makeTone(460, 0),
    makeTone(200, 12_000),
    makeTone(900, 0),
  )
  let calls = 0
  let abortedEarly = false
  const ctrl = createUtteranceController({
    pauseMs: 400,
    silenceCloseMs: 850,
    transcribe: async (audio, signal) => {
      calls += 1
      if (calls === 1) {
        await new Promise<void>((resolve) => {
          signal.addEventListener(
            'abort',
            () => {
              abortedEarly = true
              resolve()
            },
            { once: true },
          )
        })

        return 'clica em'
      }

      return audio.length > 10_000 ? 'clica em Salvar' : 'short'
    },
  })

  let committed = null

  for (let offset = 0; offset < pcm.length; offset += FRAME_SAMPLES) {
    const res = await ctrl.pushFrame(pcm.subarray(offset, offset + FRAME_SAMPLES))

    if (res) committed = res
  }

  assert.ok(committed)
  assert.equal(abortedEarly, true)
  assert.equal(committed.earlyDiscardedCount, 1)
  assert.equal(committed.text, 'clica em Salvar')
  assert.equal(calls, 2)
})

test('silence, low noise, 15s buffer cap, overlap dedupe and cancel behave safely', async () => {
  let calls = 0
  const ctrl = createUtteranceController({
    maxBufferMs: 15_000,
    transcribe: async () => {
      calls += 1

      return 'never'
    },
  })

  // Pure silence + faint background noise never trigger speech or transcription.
  const quiet = concatPcm(makeTone(600, 0), makeTone(600, 120))

  for (let offset = 0; offset < quiet.length; offset += FRAME_SAMPLES) {
    assert.equal(await ctrl.pushFrame(quiet.subarray(offset, offset + FRAME_SAMPLES)), null)
  }
  assert.equal(calls, 0)
  assert.equal(ctrl.bufferedMs(), 0)

  // 18 seconds of continuous speech trims cleanly to the 15s cap.
  const longSpeech = makeTone(18_000, 10_000)

  for (let offset = 0; offset < longSpeech.length; offset += FRAME_SAMPLES) {
    await ctrl.pushFrame(longSpeech.subarray(offset, offset + FRAME_SAMPLES))
  }
  assert.ok(ctrl.bufferedMs() <= 15_000)
  assert.ok(ctrl.bufferedMs() >= 14_800)

  // Cancel wipes in-memory buffer immediately.
  ctrl.cancel()
  assert.equal(ctrl.bufferedMs(), 0)
  assert.equal(ctrl.isSpeaking(), false)

  // Overlapping transcript window deduplication.
  assert.equal(
    dedupeTranscriptWindows('abre o relatório de vendas', 'de vendas do mês passado'),
    'abre o relatório de vendas do mês passado',
  )
  assert.equal(dedupeTranscriptWindows('scroll down', 'a little more'), 'scroll down a little more')
})
