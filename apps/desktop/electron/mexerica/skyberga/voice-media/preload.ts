// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ipcRenderer } from 'electron'
import { startVoiceMedia } from './peer.ts'
import {
  VOICE_MEDIA_CONTROL,
  VOICE_MEDIA_EVENT,
  VOICE_MEDIA_URL,
} from '../../../main/skyberga/live/voice-media-wire.ts'
import type { VoiceMediaControl } from '../../../main/skyberga/live/voice-media-wire.ts'

if (process.isMainFrame) {
  document.addEventListener(
    'DOMContentLoaded',
    () => {
      if (location.href !== VOICE_MEDIA_URL) return
      const send = (message: unknown) => {
        void ipcRenderer.invoke(VOICE_MEDIA_EVENT, message).catch(() => undefined)
      }

      try {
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
