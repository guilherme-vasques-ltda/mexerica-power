import { VIDEO_LIMITS } from '../../../shared/mexerica/video-attachments.ts'
import {
  loadClip,
  sampleClip,
  seekClip,
} from '../../../src/mexerica/video-attachments/decode-page.mjs'

import { decodeVideo, videoError } from './decode.ts'

import type { VideoMode } from '../../../shared/mexerica/video-attachments.ts'
import type { VideoSource } from './decode.ts'

const document =
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; media-src blob:"><body>'
const url = `data:text/html,${encodeURIComponent(document)}`
const maxEdge = 960
const maxMs = 15_000

export async function decodeSelectedVideo(
  source: VideoSource,
  mode: VideoMode,
  cancelled: AbortSignal,
) {
  const signal = AbortSignal.any([cancelled, AbortSignal.timeout(maxMs)])

  signal.throwIfAborted()
  const { BrowserWindow } = await import('electron')

  signal.throwIfAborted()
  const window = new BrowserWindow({
    show: false,
    webPreferences: {
      partition: 'mexerica-selected-video-decoder',
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      devTools: false,
      backgroundThrottling: false,
    },
  })
  const contents = window.webContents
  const close = () => {
    if (!window.isDestroyed()) window.destroy()
  }

  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.session.setPermissionRequestHandler((_contents, _permission, grant) => grant(false))
  contents.session.setPermissionCheckHandler(() => false)
  signal.addEventListener('abort', close, { once: true })
  try {
    await window.loadURL(url)
    signal.throwIfAborted()
    contents.on('will-navigate', (event) => event.preventDefault())
    contents.on('will-redirect', (event) => event.preventDefault())

    return await decodeVideo(
      source,
      mode,
      {
        inspect: ({ mime, bytes }) =>
          contents.executeJavaScript(
            `(${loadClip.toString()})(${JSON.stringify(mime)},"${bytes.toString('base64')}",${String(VIDEO_LIMITS.durationMs / 1000)},${seekClip.toString()})`,
          ),
        sample: (times) =>
          contents.executeJavaScript(
            `(${sampleClip.toString()})(${JSON.stringify(times)},${String(maxEdge)},${seekClip.toString()})`,
          ),
      },
      signal,
    )
  } catch (error) {
    cancelled.throwIfAborted()
    if ((error as { code?: string } | null)?.code === 'limit') throw videoError('limit')
    throw videoError('invalid_media')
  } finally {
    signal.removeEventListener('abort', close)
    close()
  }
}
