// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 364] -- The engine, its stub and its replay share one contract. */
// Common AsrEngine interface with macOS Apple Speech adapter, Windows/Linux stub, and WAV replay fake.
// Audio stays strictly in memory; no PCM or WAV files are ever written to disk.
import { spawn } from 'node:child_process'
import { isAbsolute } from 'node:path'
import { createInterface } from 'node:readline'

import { isVoiceErrorCode, VOICE_LIMITS } from '../../../../../../../packages/skyberga/src/quick.ts'

import { createUtteranceController, decodePcm16Wav } from './utterance.ts'

import type { ChildProcess } from 'node:child_process'
import type { VoiceErrorCode } from '../../../../../../../packages/skyberga/src/quick.ts'
import type { UtteranceCommit } from './utterance.ts'

export type AsrEngineId = 'apple-speech' | 'sherpa' | 'fake'

type FinalText = {
  type: 'final'
  text: string
  /** Only part of it: it went past the longest request, or its last words may be missing. */
  cut?: boolean
  /** How many words came before each short voice followed by a pause. With no text, nothing was written. */
  alone?: readonly number[]
  /** What else the recognizer took the words for. */
  others?: readonly string[]
  earlyUsed?: boolean
  endOfSpeechToTextMs?: number
}
export type AsrEvent =
  /** The microphone is open: what is said from now on is heard. */
  | { type: 'ready' }
  | { type: 'partial'; text: string }
  | FinalText
  | { type: 'level'; rms: number }
  | { type: 'error'; code: VoiceErrorCode }

export type AsrStartOptions = {
  locale: string
  pauseMs?: number
  onDeviceOnly?: boolean
  /** Keeps the microphone open and says one final per request, until it is stopped. */
  continuous?: boolean
  /** Whether macOS may ask for speech recognition now. Only a click of the person's asks. */
  ask?: boolean
  /** Words the recognizer would not expect, such as the wake word. */
  hints?: readonly string[]
}

/**
 * What somebody said over Skyberga: `sound` without its voice, 16-bit samples at 16 kHz in base64, up to
 * `since`, in seconds of the clock of the Mac. From there on the microphone heard it alone.
 */
export type HeardOver = { sound: string; since: number }

export type AsrEngine = {
  readonly id: AsrEngineId
  start(options: AsrStartOptions): Promise<boolean>
  /** `text`, the last partial, is already a whole command: a shorter silence closes it. */
  hurry?(text: string): void
  /** Tells the volume or not. With the button held it is always told. */
  level?(on: boolean): void
  /**
   * Throws away what was heard so far, with the microphone left open. With `again`, what somebody said
   * over Skyberga is heard again.
   */
  forget?(again?: HeardOver): void
  stop(): Promise<void>
  cancel(): void
  onEvent(listener: (event: AsrEvent) => void): () => void
}

const MAX_HELPER_LINE = 16_384
/** The last words of a take come after it is stopped; past this, there are none. */
const FINISH_MS = 2500

/** Local macOS Apple Speech adapter (`skyberga-asr`). Returns `voice_local_unavailable` off macOS. */
export function createAppleSpeechAsrEngine(options: {
  platform?: NodeJS.Platform
  executable: string
  launch?: typeof spawn
  finishMs?: number
}): AsrEngine {
  const platform = options.platform ?? process.platform

  if (platform === 'darwin' && !isAbsolute(options.executable)) {
    throw new TypeError('Expected absolute ASR helper path')
  }
  const listeners = new Set<(event: AsrEvent) => void>()
  let child: ChildProcess | null = null
  let active = false
  let finished: (() => void) | null = null

  const emit = (event: AsrEvent) => {
    for (const listener of listeners) listener(event)
  }

  const tell = (
    message:
      | { op: 'hurry'; text: string }
      | ({ op: 'forget' } & Partial<HeardOver>)
      | { op: 'cancel' }
      | { op: 'level'; on: boolean },
  ) => {
    try {
      child?.stdin?.write(JSON.stringify(message) + '\n')
    } catch {
      /* A helper that is gone tells so on its own. */
    }
  }

  function cleanup(killChild: boolean) {
    active = false
    finished?.()
    const proc = child

    child = null
    if (proc && killChild && proc.exitCode === null && proc.signalCode === null) {
      proc.kill('SIGKILL')
    }
  }

  return {
    id: 'apple-speech',
    onEvent(listener) {
      listeners.add(listener)

      return () => {
        listeners.delete(listener)
      }
    },
    async start(startOpts) {
      if (platform !== 'darwin') {
        emit({ type: 'error', code: 'voice_local_unavailable' })

        return false
      }
      if (active) return true
      const proc = (options.launch ?? spawn)(options.executable, [], {
        stdio: ['pipe', 'pipe', 'ignore'],
      })

      child = proc
      active = true
      const rl = createInterface({ input: proc.stdout! })

      rl.on('line', (line) => {
        if (!active || child !== proc || line.length > MAX_HELPER_LINE) return
        try {
          const msg = JSON.parse(line) as Record<string, unknown>

          if (msg.type === 'ready') emit({ type: 'ready' })
          else if (msg.type === 'end') finished?.()
          else if (msg.type === 'partial' && typeof msg.text === 'string' && msg.text.trim()) {
            emit({
              type: 'partial',
              text: msg.text.trim().slice(0, VOICE_LIMITS.maxTranscriptChars),
            })
          } else if (msg.type === 'final' && typeof msg.text === 'string') {
            const alone = Array.isArray(msg.alone) ? msg.alone.filter(Number.isInteger) : []
            const others = Array.isArray(msg.others)
              ? msg.others.filter((one) => typeof one === 'string')
              : []

            if (!msg.text.trim() && !alone.length) return
            const said = msg.text.trim()
            const text = said.slice(0, VOICE_LIMITS.maxTranscriptChars)
            const cut = msg.cut === true || text !== said

            emit({
              type: 'final',
              text,
              ...(cut && { cut }),
              ...(alone.length > 0 && { alone }),
              ...(others.length > 0 && { others }),
            })
          } else if (
            msg.type === 'level' &&
            typeof msg.rms === 'number' &&
            Number.isFinite(msg.rms)
          ) {
            emit({ type: 'level', rms: Math.max(0, Math.min(1, msg.rms)) })
          } else if (msg.type === 'error' && isVoiceErrorCode(msg.code)) {
            cleanup(true)
            emit({ type: 'error', code: msg.code })
          }
        } catch {
          /* Ignore malformed helper lines cleanly. */
        }
      })
      // A helper that closed tells of its own take only, never of the one that came after it.
      const lost = () => {
        if (child !== proc) return
        const stopping = finished !== null

        cleanup(false)
        if (!stopping) emit({ type: 'error', code: 'voice_local_unavailable' })
      }

      // Writing to a helper that is already gone is the same as losing it.
      proc.stdin?.on('error', lost)
      proc.once('error', lost)
      proc.once('exit', () => {
        rl.close()
        lost()
      })
      proc.stdin?.write(
        JSON.stringify({
          op: 'start',
          locale: startOpts.locale,
          onDeviceOnly: startOpts.onDeviceOnly !== false,
          continuous: startOpts.continuous === true,
          ask: startOpts.ask === true,
          hints: startOpts.hints ?? [],
        }) + '\n',
      )

      return true
    },
    hurry: (text) => tell({ op: 'hurry', text }),
    level: (on) => tell({ op: 'level', on }),
    forget: (again) => tell({ op: 'forget', ...again }),
    async stop() {
      const proc = child

      if (!proc) return
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => finished?.(), options.finishMs ?? FINISH_MS)

        finished = () => {
          clearTimeout(timer)
          finished = null
          resolve()
        }
        try {
          proc.stdin?.write(JSON.stringify({ op: 'stop' }) + '\n')
        } catch {
          finished()
        }
      })
      if (child === proc) cleanup(true)
    },
    cancel() {
      if (!child) return
      tell({ op: 'cancel' })
      cleanup(true)
    },
  }
}

/** Placeholder adapter for Windows/Linux local ASR until offline model support is added. */
export function createSherpaAsrStub(): AsrEngine {
  const listeners = new Set<(event: AsrEvent) => void>()

  return {
    id: 'sherpa',
    onEvent(listener) {
      listeners.add(listener)

      return () => {
        listeners.delete(listener)
      }
    },
    async start() {
      for (const listener of listeners) {
        listener({ type: 'error', code: 'voice_local_unavailable' })
      }

      return false
    },
    async stop() {},
    cancel() {},
  }
}

/** Deterministic in-memory WAV replay ASR engine for tests and latency benchmarks. */
export function createFakeAsrEngine(options: {
  transcribe: (pcm: Int16Array, signal: AbortSignal) => Promise<string>
  pauseMs?: number
  silenceCloseMs?: number
  energyThreshold?: number
  now?: () => number
}) {
  const listeners = new Set<(event: AsrEvent) => void>()
  let running = false
  let controller: ReturnType<typeof createUtteranceController> | null = null

  const emit = (event: AsrEvent) => {
    for (const listener of listeners) listener(event)
  }

  const engine: AsrEngine & {
    replayWav(wav: Uint8Array, frameMs?: number): Promise<UtteranceCommit[]>
  } = {
    id: 'fake',
    onEvent(listener) {
      listeners.add(listener)

      return () => {
        listeners.delete(listener)
      }
    },
    async start(startOpts) {
      running = true
      controller = createUtteranceController({
        pauseMs: startOpts.pauseMs ?? options.pauseMs,
        silenceCloseMs: options.silenceCloseMs,
        energyThreshold: options.energyThreshold,
        transcribe: options.transcribe,
        onPartial: (text) => emit({ type: 'partial', text }),
        onLevel: (rms) => emit({ type: 'level', rms }),
        now: options.now,
      })
      emit({ type: 'ready' })

      return true
    },
    async stop() {
      if (!running || !controller) return
      const committed = await controller.release()

      if (committed) {
        emit({
          type: 'final',
          text: committed.text,
          earlyUsed: committed.earlyUsed,
          endOfSpeechToTextMs: committed.endOfSpeechToTextMs,
        })
      }
      running = false
    },
    cancel() {
      controller?.cancel()
      running = false
    },
    async replayWav(wav: Uint8Array, frameMs = VOICE_LIMITS.frameMs): Promise<UtteranceCommit[]> {
      if (!running || !controller) return []
      const { sampleRate, samples } = decodePcm16Wav(wav)
      const frameSize = Math.max(1, Math.floor((sampleRate * frameMs) / 1000))
      const commits: UtteranceCommit[] = []

      for (let offset = 0; offset < samples.length; offset += frameSize) {
        if (!running) break
        const slice = samples.subarray(offset, Math.min(samples.length, offset + frameSize))
        const committed = await controller.pushFrame(slice)

        if (committed) {
          commits.push(committed)
          emit({
            type: 'final',
            text: committed.text,
            earlyUsed: committed.earlyUsed,
            endOfSpeechToTextMs: committed.endOfSpeechToTextMs,
          })
        }
      }

      return commits
    },
  }

  return engine
}
