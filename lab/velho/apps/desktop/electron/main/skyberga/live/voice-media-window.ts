// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { fileURLToPath } from 'node:url'
import { BrowserWindow, session } from 'electron'
import { isVoiceConnectionSdp } from '../../../../../../packages/skyberga/src/v1.4.ts'
import { asObject, LiveFault } from './live-transport.ts'
import { voiceDeferred } from './voice-deferred.ts'
import {
  VOICE_CLOSE_MS,
  VOICE_MEDIA_CONTROL,
  VOICE_MEDIA_EVENT,
  VOICE_MEDIA_ORIGIN,
  VOICE_MEDIA_URL,
} from './voice-media-wire.ts'
import type { VoiceMediaControl } from './voice-media-wire.ts'
import type { Events } from './live-transport.ts'
import type { WebContents } from 'electron'

const admitted = new Map<WebContents, () => boolean>()
let mediaSession: ReturnType<typeof session.fromPartition> | undefined

function isolate() {
  if (mediaSession) return mediaSession
  const isolated = session.fromPartition('skyberga-private-voice-media', { cache: false })
  const permits = (contents: WebContents | null, origin: string | undefined, url: string) =>
    (origin === VOICE_MEDIA_ORIGIN || origin === VOICE_MEDIA_ORIGIN + '/') &&
    url === VOICE_MEDIA_URL &&
    !!contents &&
    admitted.get(contents)?.() === true

  isolated.setPermissionCheckHandler(
    (contents, permission, requestingOrigin, details) =>
      permission === 'media' &&
      details.isMainFrame &&
      details.mediaType === 'audio' &&
      permits(contents, requestingOrigin, details.requestingUrl ?? contents?.getURL() ?? ''),
  )
  isolated.setPermissionRequestHandler((contents, permission, resolve, details) => {
    resolve(
      permission === 'media' &&
        details.isMainFrame &&
        'mediaTypes' in details &&
        details.mediaTypes?.length === 1 &&
        details.mediaTypes[0] === 'audio' &&
        permits(contents, details.securityOrigin, details.requestingUrl),
    )
  })
  isolated.protocol.handle('app', (request) =>
    request.method === 'GET' && request.url === VOICE_MEDIA_URL
      ? new Response('<!doctype html><meta charset="utf-8"><title></title>', {
          headers: {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'no-store',
            'content-security-policy':
              "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
            'permissions-policy': 'microphone=(self), camera=(), display-capture=()',
            'referrer-policy': 'no-referrer',
            'x-content-type-options': 'nosniff',
          },
        })
      : new Response(null, { status: 404 }),
  )
  isolated.on('will-download', (event) => event.preventDefault())
  isolated.webRequest.onBeforeRequest((details, resolve) =>
    resolve({ cancel: details.url !== VOICE_MEDIA_URL || details.resourceType !== 'mainFrame' }),
  )
  mediaSession = isolated

  return isolated
}

export function createVoiceWindow(allowed: () => boolean, pcm = false) {
  const isolated = isolate()
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      session: isolated,
      preload: fileURLToPath(new URL('./skyberga-voice-media-preload.cjs', import.meta.url)),
      additionalArguments: pcm ? ['--skyberga-pcm'] : [],
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      devTools: false,
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required',
    },
  })
  const contents = win.webContents

  admitted.set(contents, allowed)
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-attach-webview', (event) => event.preventDefault())
  contents.on('will-frame-navigate', (event) => event.preventDefault())
  contents.on('will-redirect', (event) => event.preventDefault())

  return { win, revoke: () => admitted.delete(contents) }
}

export type OpenVoiceMedia = typeof openVoiceMedia
export function openVoiceMedia(
  allowed: () => boolean,
  events: Pick<Events, 'caption' | 'speaking' | 'disconnected'>,
) {
  const { win, revoke } = createVoiceWindow(allowed)
  const contents = win.webContents
  const offer = voiceDeferred<string>()
  const ready = voiceDeferred<void>()
  const gone = voiceDeferred<void>()
  let offered = false
  let answered = false
  let connected = false
  let closing = false
  let destroyed = false
  let timer: ReturnType<typeof setTimeout> | undefined

  void offer.promise.catch(() => undefined)
  void ready.promise.catch(() => undefined)

  function finalize(code: 'openai_live_disconnected' | 'live_mic_permission_denied') {
    if (destroyed) return
    destroyed = true
    clearTimeout(timer)
    revoke()
    offer.reject(new LiveFault(code))
    ready.reject(new LiveFault(code))
    if (!win.isDestroyed()) win.destroy()
    gone.resolve()
    if (connected && !closing) events.disconnected()
  }

  const failed = () => finalize('openai_live_disconnected')
  const send = (command: VoiceMediaControl) => {
    if (destroyed || win.isDestroyed()) return
    try {
      contents.mainFrame.send(VOICE_MEDIA_CONTROL, command)
    } catch {
      failed()
    }
  }

  contents.on('render-process-gone', failed)
  contents.on('preload-error', failed)
  win.once('closed', failed)
  contents.ipc.handle(VOICE_MEDIA_EVENT, (event, message: unknown) => {
    if (
      destroyed ||
      event.sender !== contents ||
      event.senderFrame !== contents.mainFrame ||
      event.senderFrame?.url !== VOICE_MEDIA_URL
    )
      return
    const value = asObject(message)

    if (closing && value.type !== 'closed' && value.type !== 'finished') return
    switch (value.type) {
      case 'offer':
        if (offered || !allowed() || !isVoiceConnectionSdp(value.sdp)) return failed()
        offered = true
        offer.resolve(value.sdp)

        return
      case 'ready':
        if (!answered || connected || !allowed()) return failed()
        connected = true
        ready.resolve()

        return
      case 'closed':
      case 'finished':
      case 'failed':
        return failed()
      case 'mic_denied':
        return finalize('live_mic_permission_denied')
      case 'speaking':
        if (connected && allowed() && typeof value.value === 'boolean')
          events.speaking?.(value.value)

        return
      case 'caption':
        if (
          connected &&
          allowed() &&
          (value.speaker === 'user' || value.speaker === 'model') &&
          typeof value.text === 'string' &&
          value.text.length <= 1000
        )
          events.caption?.(value.speaker, value.text)
    }
  })
  void contents.loadURL(VOICE_MEDIA_URL).catch(failed)

  return {
    offer: offer.promise,
    ready: ready.promise,
    gone: gone.promise,
    answer(sdp: string) {
      if (!offered || answered || !allowed() || !isVoiceConnectionSdp(sdp)) return failed()
      answered = true
      send({ type: 'answer', sdp })
    },
    activate: (remainingMs: number) => send({ type: 'activate', remainingMs }),
    renew: (remainingMs: number) => send({ type: 'renew', remainingMs }),
    interrupt: () => send({ type: 'interrupt' }),
    close(immediate = false) {
      if (destroyed) return
      if (immediate) {
        closing = true

        return failed()
      }
      if (closing) return
      closing = true
      revoke()
      try {
        contents.setAudioMuted(true)
      } catch {
        return failed()
      }
      timer = setTimeout(failed, VOICE_CLOSE_MS)
      send({ type: 'close' })
    },
  }
}
