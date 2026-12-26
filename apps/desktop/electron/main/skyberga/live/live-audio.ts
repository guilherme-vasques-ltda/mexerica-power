// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { spawn } from 'node:child_process'
import { Duplex } from 'node:stream'
import { createInterface } from 'node:readline'
import type { LivePauseReason } from '../../../../../../packages/skyberga/src/v1.4.ts'
import { asObject, decodeAudio, LiveFault } from './live-transport.ts'

export const AUDIO_PAUSES = {
  live_mic_permission_denied: 'mic_permission',
  live_mic_unavailable: 'mic_unavailable',
  live_audio_failed: 'audio_failed',
} as const satisfies Record<string, LivePauseReason>
type AudioError = keyof typeof AUDIO_PAUSES
const HOST_ERRORS = {
  permission: 'live_mic_permission_denied',
  unavailable: 'live_mic_unavailable',
  internalError: 'live_audio_failed',
} as const satisfies Record<string, AudioError>

/** An answer arrives in bursts, faster than the sound helper reads it. */
const maxAnswerWaiting = 4 * 1024 * 1024

export class LiveAudioFault extends LiveFault {
  readonly reason: (typeof AUDIO_PAUSES)[AudioError]
  constructor(code: AudioError) {
    super(code)
    this.reason = AUDIO_PAUSES[code]
  }
}

export type Audio = {
  play(bytes: Uint8Array): boolean
  interrupt(): Promise<void>
  mute(value: boolean): void
  close(): void
}
export type AudioEvents = {
  audio(bytes: Uint8Array): void
  voice(): void
  drained(): void
  secure(): void
  lost(reason: LiveAudioFault['reason']): void
}
export type OpenAudio = (signal: AbortSignal, events: AudioEvents) => Promise<Audio>

export function nativeLiveAudio(executable: string): OpenAudio {
  return async (signal, events) => {
    signal.throwIfAborted()
    if (process.platform !== 'darwin') throw new LiveAudioFault('live_audio_failed')

    return openLiveAudioHost(executable, signal, events)
  }
}

export async function openLiveAudioHost(
  executable: string,
  signal: AbortSignal,
  events: AudioEvents,
  startupMs = 30_000,
): Promise<Audio> {
  signal.throwIfAborted()

  return new Promise((resolve, reject) => {
    const child = spawn(executable, [], { stdio: ['pipe', 'pipe', 'ignore', 'pipe'] })
    const control = child.stdio[3]
    const input = child.stdin
    const output = child.stdout

    if (!input || !output || !(control instanceof Duplex)) {
      child.kill('SIGKILL')
      reject(new LiveAudioFault('live_audio_failed'))

      return
    }
    const lines = createInterface({ input: output })
    let opening = false
    let ready = false
    let muted = true
    let closed = false
    let epoch = 0
    const acks = new Map<number, () => void>()
    const timeout = setTimeout(
      () => close(opening ? 'live_mic_unavailable' : 'live_audio_failed'),
      startupMs,
    )

    function close(error?: AudioError) {
      if (closed) return
      closed = true
      clearTimeout(timeout)
      for (const ack of acks.values()) ack()
      acks.clear()
      lines.close()
      signal.removeEventListener('abort', abort)
      child.kill('SIGKILL')
      const fault = error ? new LiveAudioFault(error) : undefined

      if (!ready) {
        const reason: unknown = signal.reason

        reject(
          fault ?? (reason instanceof Error ? reason : new DOMException('Aborted', 'AbortError')),
        )
      } else if (fault) events.lost(fault.reason)
    }

    const abort = () => close()
    const command = (entry: object, stream = input) => {
      const limit = stream === input ? maxAnswerWaiting : 48 * 1024

      if (closed || stream.destroyed || stream.writableLength > limit) return false
      stream.write(JSON.stringify(entry) + '\n')

      return true
    }
    const audio: Audio = {
      play: (bytes) => command({ play: Buffer.from(bytes).toString('base64'), epoch }),
      interrupt() {
        const id = ++epoch

        return new Promise((done) => {
          if (!command({ flush: id }, control)) close('live_audio_failed')
          if (closed) done()
          else {
            const timer = setTimeout(() => close('live_audio_failed'), 250)

            acks.set(id, () => {
              clearTimeout(timer)
              done()
            })
          }
        })
      },
      mute(value) {
        muted = value
        if (!command({ mute: value }, control)) close('live_audio_failed')
      },
      close: abort,
    }

    signal.addEventListener('abort', abort, { once: true })
    const failed = () => close('live_audio_failed')

    child.once('error', failed)
    child.once('close', failed)
    input.on('error', failed)
    control.on('error', failed)
    output.on('error', failed)
    lines.on('line', (line) => {
      if (closed || line.length > 64 * 1024) return
      let message: ReturnType<typeof asObject>

      try {
        message = asObject(JSON.parse(line))
      } catch {
        return failed()
      }
      if (typeof message.failure === 'string') {
        const reason = message.failure as keyof typeof HOST_ERRORS

        return close(Object.hasOwn(HOST_ERRORS, reason) ? HOST_ERRORS[reason] : 'live_audio_failed')
      }
      if (message.opening === true) opening = true
      else if (message.sampleReady === true && opening && !ready) {
        clearTimeout(timeout)
        ready = true
        resolve(audio)
      } else if (message.secure === true) events.secure()
      else if (message.drained === epoch) events.drained()
      else if (message.voice) events.voice()
      else if (typeof message.flushed === 'number') {
        acks.get(message.flushed)?.()
        acks.delete(message.flushed)
      } else if (ready && !muted && !signal.aborted) {
        const bytes = decodeAudio(message.audio)

        if (bytes) events.audio(bytes)
      }
    })
    if (signal.aborted) abort()
  })
}

type MicrophoneAccess = {
  getMediaAccessStatus(kind: 'microphone'): string
  askForMediaAccess(kind: 'microphone'): Promise<boolean>
}

export function withMicrophonePermission(access: MicrophoneAccess, open: OpenAudio): OpenAudio {
  return async (signal, events) => {
    signal.throwIfAborted()
    const status = access.getMediaAccessStatus('microphone')

    if (
      status === 'denied' ||
      status === 'restricted' ||
      (status === 'not-determined' && !(await access.askForMediaAccess('microphone')))
    ) {
      signal.throwIfAborted()
      throw new LiveAudioFault('live_mic_permission_denied')
    }
    signal.throwIfAborted()

    return open(signal, events)
  }
}
