// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ipcRenderer } from 'electron'
import { startVoiceMedia } from './peer.ts'
import { startPcm } from './pcm.ts'
import {
  VOICE_MEDIA_CONTROL,
  VOICE_MEDIA_EVENT,
  VOICE_MEDIA_URL,
} from '../../../main/skyberga/live/voice-media-wire.ts'
import type { PcmCommand, VoiceMediaControl } from '../../../main/skyberga/live/voice-media-wire.ts'

if (process.isMainFrame) {
  document.addEventListener(
    'DOMContentLoaded',
    () => {
      if (location.href !== VOICE_MEDIA_URL) return
      const send = (message: unknown) => {
        void ipcRenderer.invoke(VOICE_MEDIA_EVENT, message).catch(() => undefined)
      }

      try {
        if (process.argv.includes('--skyberga-pcm')) {
          void startPcm(send).then(
            (control) =>
              ipcRenderer.on(VOICE_MEDIA_CONTROL, (_event, command: PcmCommand) =>
                control(command),
              ),
            (error: unknown) =>
              send({
                type:
                  error instanceof DOMException && error.name === 'NotAllowedError'
                    ? 'mic_denied'
                    : 'failed',
              }),
          )

          return
        }
        const control = startVoiceMedia(send)

        ipcRenderer.on(VOICE_MEDIA_CONTROL, (_event, command: VoiceMediaControl) =>
          control(command),
        )
      } catch {
        send({ type: 'failed' })
      }
    },
    { once: true },
  )
}
