// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Energy-based VAD, early pause transcription with resume discard, 15s in-memory buffer trim,
// and overlapping transcript window deduplication. Audio never touches disk.
// Portions inspired by Freefall early.py (MIT) and Steelman transcription.py (Apache-2.0);
// rewritten from scratch for Mexerica Skyberga Quick.
import { VOICE_LIMITS } from '../../../../../../../packages/skyberga/src/quick.ts'

export { decodePcm16Wav, encodePcm16Wav } from './wav.ts'

export type UtteranceCommit = {
  text: string
  earlyUsed: boolean
  earlyDiscardedCount: number
  bufferedMs: number
  endOfSpeechToTextMs: number
}

export type UtteranceOptions = {
  sampleRate?: number
  energyThreshold?: number
  pauseMs?: number
  silenceCloseMs?: number
  maxBufferMs?: number
  transcribe: (pcm: Int16Array, signal: AbortSignal) => Promise<string>
  onPartial?: (text: string) => void
  onLevel?: (rms: number) => void
  now?: () => number
}

/** Linear RMS energy in [0, 1] for 16-bit signed mono PCM samples. */
export function computeFrameRms(samples: Int16Array): number {
  if (samples.length === 0) return 0
  let sum = 0

  for (const sample of samples) {
    const norm = sample / 32768

    sum += norm * norm
  }

  return Math.sqrt(sum / samples.length)
}

const foldWord = (word: string) =>
  word
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')

/** Merges two overlapping ASR windows by trimming duplicate boundary words. */
export function dedupeTranscriptWindows(
  previous: string,
  next: string,
  maxOverlapWords: number = VOICE_LIMITS.overlapDedupeWords,
): string {
  const prevWords = previous.trim().split(/\s+/).filter(Boolean)
  const nextWords = next.trim().split(/\s+/).filter(Boolean)

  if (prevWords.length === 0) return nextWords.join(' ')
  if (nextWords.length === 0) return prevWords.join(' ')
  const maxK = Math.min(maxOverlapWords, prevWords.length, nextWords.length)

  for (let k = maxK; k >= 1; k--) {
    let matches = true

    for (let i = 0; i < k; i++) {
      if (foldWord(prevWords[prevWords.length - k + i]!) !== foldWord(nextWords[i]!)) {
        matches = false
        break
      }
    }
    if (matches) return [...prevWords, ...nextWords.slice(k)].join(' ')
  }

  return [...prevWords, ...nextWords].join(' ')
}

/**
 * In-memory utterance controller with pause-triggered early transcription.
 * Partial/early transcripts never act on their own; resuming speech discards any early hypothesis.
 */
export function createUtteranceController(options: UtteranceOptions) {
  const sampleRate = options.sampleRate ?? VOICE_LIMITS.sampleRateHz
  const threshold = options.energyThreshold ?? 0.02
  const pauseMs = Math.min(
    VOICE_LIMITS.maxPauseMs,
    Math.max(VOICE_LIMITS.minPauseMs, options.pauseMs ?? VOICE_LIMITS.defaultPauseMs),
  )
  const silenceCloseMs = Math.max(
    pauseMs + 100,
    options.silenceCloseMs ?? VOICE_LIMITS.silenceCloseMs,
  )
  const maxSamples = Math.floor(
    ((options.maxBufferMs ?? VOICE_LIMITS.maxBufferMs) / 1000) * sampleRate,
  )
  const clock = options.now ?? (() => performance.now())

  let chunks: Int16Array[] = []
  let totalSamples = 0
  let speechDetected = false
  let silenceMs = 0
  let earlyDiscardedCount = 0
  let earlyJob: {
    abort: AbortController
    promise: Promise<string>
    sampleCount: number
  } | null = null

  function snapshotPcm(): Int16Array {
    const out = new Int16Array(totalSamples)
    let offset = 0

    for (const chunk of chunks) {
      out.set(chunk, offset)
      offset += chunk.length
    }

    return out
  }

  function wipeBuffer() {
    for (const chunk of chunks) chunk.fill(0)
    chunks = []
    totalSamples = 0
  }

  function trimToCap() {
    while (totalSamples > maxSamples && chunks.length > 0) {
      const overflow = totalSamples - maxSamples
      const head = chunks[0]!

      if (head.length <= overflow) {
        head.fill(0)
        chunks.shift()
        totalSamples -= head.length
      } else {
        const kept = head.slice(overflow)

        head.fill(0)
        chunks[0] = kept
        totalSamples -= overflow
      }
    }
  }

  function discardEarly() {
    if (!earlyJob) return
    earlyJob.abort.abort()
    earlyJob = null
    earlyDiscardedCount += 1
  }

  function startEarly() {
    if (earlyJob || totalSamples === 0) return
    const abort = new AbortController()
    const pcm = snapshotPcm()
    const sampleCount = totalSamples
    const promise = options
      .transcribe(pcm, abort.signal)
      .then((text) => {
        if (!abort.signal.aborted && text.trim()) options.onPartial?.(text.trim())

        return text.trim()
      })
      .catch(() => '')

    earlyJob = { abort, promise, sampleCount }
  }

  async function finalize(): Promise<UtteranceCommit | null> {
    if (!speechDetected || totalSamples === 0) {
      reset()

      return null
    }
    const closeStart = clock()
    const bufferedMs = Math.round((totalSamples / sampleRate) * 1000)
    const discarded = earlyDiscardedCount
    let text: string
    let earlyUsed = false

    if (earlyJob && !earlyJob.abort.signal.aborted) {
      text = await earlyJob.promise
      earlyUsed = text.length > 0
      earlyJob = null
    } else {
      text = (
        await options.transcribe(snapshotPcm(), new AbortController().signal).catch(() => '')
      ).trim()
    }
    const endOfSpeechToTextMs = Math.max(0, Math.round((clock() - closeStart) * 1000) / 1000)

    reset()
    if (!text) return null

    return {
      text: text.slice(0, VOICE_LIMITS.maxTranscriptChars),
      earlyUsed,
      earlyDiscardedCount: discarded,
      bufferedMs,
      endOfSpeechToTextMs,
    }
  }

  function reset() {
    if (earlyJob) {
      earlyJob.abort.abort()
      earlyJob = null
    }
    wipeBuffer()
    speechDetected = false
    silenceMs = 0
    earlyDiscardedCount = 0
  }

  return {
    bufferedMs: () => Math.round((totalSamples / sampleRate) * 1000),
    isSpeaking: () => speechDetected,
    hasEarlyHypothesis: () => earlyJob !== null,
    cancel: reset,
    async pushFrame(frame: Int16Array): Promise<UtteranceCommit | null> {
      const rms = computeFrameRms(frame)

      options.onLevel?.(rms)
      const frameMs = (frame.length / sampleRate) * 1000
      const voiced = rms >= threshold

      if (voiced) {
        if (earlyJob) discardEarly()
        speechDetected = true
        silenceMs = 0
        chunks.push(frame.slice())
        totalSamples += frame.length
        trimToCap()

        return null
      }
      if (!speechDetected) return null
      chunks.push(frame.slice())
      totalSamples += frame.length
      trimToCap()
      silenceMs += frameMs
      if (silenceMs >= pauseMs && !earlyJob) startEarly()
      if (silenceMs >= silenceCloseMs) return finalize()

      return null
    },
    release: finalize,
  }
}
