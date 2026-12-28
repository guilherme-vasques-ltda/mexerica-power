// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { LiveAudioFault } from './audio-fault.ts'
import type { AudioError } from './audio-fault.ts'
import { asObject, maxAudioBytes } from './live-transport.ts'
import { createVoiceWindow } from './voice-media-window.ts'
import { VOICE_MEDIA_CONTROL, VOICE_MEDIA_EVENT, VOICE_MEDIA_URL } from './voice-media-wire.ts'
import type { Audio, AudioEvents } from './live-audio.ts'
import type { PcmCommand } from './voice-media-wire.ts'

export async function openPcAudio(signal: AbortSignal, events: AudioEvents): Promise<Audio> {
  signal.throwIfAborted()
  let closed = false
  const { win, revoke } = createVoiceWindow(() => !closed && !signal.aborted, true)
  const contents = win.webContents

  return new Promise((resolve, reject) => {
    let ready = false
    let muted = true
    let mic = 0
    let serial = 0
    let pending = 0
    const acks = new Map<number, () => void>()
    const timer = setTimeout(() => close('live_mic_unavailable'), 30_000)

    function close(reason?: AudioError) {
      if (closed) return
      closed = true
      revoke()
      signal.removeEventListener('abort', abort)
      clearTimeout(timer)
      for (const ack of acks.values()) ack()
      acks.clear()
      if (!win.isDestroyed()) win.destroy()
      const fault = new LiveAudioFault(reason ?? 'live_audio_failed')

      if (!ready) reject(signal.aborted && signal.reason instanceof Error ? signal.reason : fault)
      else if (reason) events.lost(fault.reason)
    }
    const abort = () => close()
    const failed = () => close('live_audio_failed')
    const send = (command: PcmCommand) => {
      if (closed || signal.aborted) return false
      try {
        contents.mainFrame.send(VOICE_MEDIA_CONTROL, command)

        return true
      } catch {
        failed()

        return false
      }
    }
    const audio: Audio = {
      play(bytes) {
        if (!bytes.length || bytes.length % 2 || bytes.length > maxAudioBytes) return false
        pending += bytes.length
        if (pending > 4 * 1024 * 1024) {
          failed()

          return false
        }

        return send({ type: 'play', bytes, id: ++serial })
      },
      mute(value) {
        muted = value
        send({ type: 'mute', value, id: ++mic })
      },
      interrupt() {
        pending = 0
        const id = ++serial

        return new Promise((done) => {
          if (!send({ type: 'flush', id })) return done()
          const expiry = setTimeout(failed, 250)

          acks.set(id, () => {
            clearTimeout(expiry)
            done()
          })
        })
      },
      close: abort,
    }

    signal.addEventListener('abort', abort, { once: true })
    contents.on('render-process-gone', failed)
    contents.on('preload-error', failed)
    win.once('unresponsive', failed)
    win.once('closed', failed)
    contents.ipc.handle(VOICE_MEDIA_EVENT, (event, message: unknown) => {
      if (
        closed ||
        signal.aborted ||
        event.sender !== contents ||
        event.senderFrame !== contents.mainFrame ||
        event.senderFrame?.url !== VOICE_MEDIA_URL
      )
        return
      const value = asObject(message)

      if (value.type === 'mic_denied') return close('live_mic_permission_denied')
      if (value.type === 'failed') return close('live_mic_unavailable')
      if (!ready && value.type === 'ready') {
        ready = true
        clearTimeout(timer)

        return resolve(audio)
      }
      if (!ready) return
      if (value.type === 'voice' && !muted) events.voice()
      if (value.type === 'flushed' && typeof value.id === 'number') {
        acks.get(value.id)?.()
        acks.delete(value.id)
      }
      if (value.type === 'drained' && value.id === serial) {
        pending = 0
        events.drained()
      }
      if (value.type === 'audio' && value.bytes instanceof Uint8Array) {
        const bytes = value.bytes

        try {
          if (!muted && value.id === mic && bytes.length === 1024) events.audio(bytes)
        } finally {
          bytes.fill(0)
        }
      }
    })
    if (signal.aborted) return abort()
    void contents.loadURL(VOICE_MEDIA_URL).catch(failed)
  })
}
