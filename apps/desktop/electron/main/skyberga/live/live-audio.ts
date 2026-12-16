// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { spawn } from 'node:child_process'
import { Duplex } from 'node:stream'
import { createInterface } from 'node:readline'
import { asObject, decodeAudio, LiveFault } from './live-transport.ts'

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
  lost(): void
}
export type OpenAudio = (signal: AbortSignal, events: AudioEvents) => Promise<Audio>

export function nativeLiveAudio(executable: string): OpenAudio {
  return (signal, events) =>
    new Promise((resolve, reject) => {
      if (signal.aborted || process.platform !== 'darwin') {
        reject(new LiveFault('live_mic_permission_denied'))

        return
      }
      const child = spawn(executable, [], { stdio: ['pipe', 'pipe', 'ignore', 'pipe'] })
      const control = child.stdio[3]
      const input = child.stdin
      const output = child.stdout

      if (!input || !output || !(control instanceof Duplex)) {
        child.kill('SIGKILL')
        reject(new LiveFault('live_comm_error'))

        return
      }
      const lines = createInterface({ input: output })
      let ready = false
      let closed = false
      let epoch = 0
      const acks = new Map<number, () => void>()
      const finish = () => {
        for (const ack of acks.values()) ack()
        acks.clear()
      }
      const timeout = setTimeout(() => close('live_mic_permission_denied'), 30_000)

      function close(error?: 'live_mic_permission_denied' | 'live_comm_error') {
        if (closed) return
        closed = true
        clearTimeout(timeout)
        finish()
        lines.close()
        signal.removeEventListener('abort', abort)
        child.kill('SIGKILL')
        if (!ready) reject(new LiveFault(error ?? 'live_comm_error'))
        else if (error) events.lost()
      }

      const abort = () => close()
      const command = (entry: object, stream = input) => {
        if (closed || stream.destroyed || stream.writableLength > 48 * 1024) return false
        stream.write(JSON.stringify(entry) + '\n')

        return true
      }
      const audio: Audio = {
        play: (bytes) => command({ play: Buffer.from(bytes).toString('base64'), epoch }),
        interrupt() {
          const id = ++epoch

          return new Promise((done) => {
            if (!command({ flush: id }, control)) close('live_comm_error')
            if (closed) done()
            else {
              const timer = setTimeout(() => close('live_comm_error'), 250)

              acks.set(id, () => {
                clearTimeout(timer)
                done()
              })
            }
          })
        },
        mute(value) {
          if (!command({ mute: value }, control)) close('live_comm_error')
        },
        close: abort,
      }

      signal.addEventListener('abort', abort, { once: true })
      const exited = () => {
        close('live_comm_error')
        finish()
      }

      child.once('error', exited)
      child.once('close', exited)
      input.on('error', () => close('live_comm_error'))
      control.on('error', () => close('live_comm_error'))
      lines.on('line', (line) => {
        if (closed || line.length > 64 * 1024) return
        let message: ReturnType<typeof asObject>

        try {
          message = asObject(JSON.parse(line))
        } catch {
          return close('live_comm_error')
        }
        if (message.ready && !ready) {
          clearTimeout(timeout)
          ready = true
          resolve(audio)
        } else if (message.denied) close('live_mic_permission_denied')
        else if (message.secure) events.secure()
        else if (message.drained === epoch) events.drained()
        else if (message.voice) events.voice()
        else if (typeof message.flushed === 'number') {
          acks.get(message.flushed)?.()
          acks.delete(message.flushed)
        } else if (ready && !signal.aborted) {
          const bytes = decodeAudio(message.audio)

          if (bytes) events.audio(bytes)
        }
      })
      if (signal.aborted) abort()
    })
}
