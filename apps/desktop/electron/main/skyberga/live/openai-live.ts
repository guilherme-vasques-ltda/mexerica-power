// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { liveInstructions } from './live-tools-schema.ts'
import {
  asObject,
  captionLines,
  connectSocket,
  decodeAudio,
  playbackRate,
} from './live-transport.ts'
import { pcm24 } from './openai-realtime.ts'

import type { LiveConfig } from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { Events, Socket } from './live-transport.ts'

export const OPENAI_LIVE_MODEL = 'gpt-live-1.2'
const url = 'wss://api.openai.com/v1/live/sessions'

/** After Esc, the audio GPT-Live already sent is dropped for a moment. */
export const OPENAI_LIVE_HUSH_MS = 1500

/** GPT-Live has no short-lived client token: the key goes in a header, never in the URL. */
export type KeyedSocketFactory = (url: string, headers: Record<string, string>) => Socket
export const openKeyedSocket: KeyedSocketFactory = (target, headers) =>
  new WebSocket(target, { headers })

/** The socket refuses a bad key without saying why; ask the API first, at no cost. */
export async function openaiKeyRefused(key: string, signal: AbortSignal, send = fetch) {
  const response = await send('https://api.openai.com/v1/models?limit=1', {
    redirect: 'error',
    cache: 'no-store',
    signal,
    headers: { authorization: `Bearer ${key}` },
  })

  return response.status === 401 || response.status === 403
}

export const openaiLiveInstructions =
  `${
    liveInstructions
  } You hear the user live, but you cannot see the screen and you have no tools: never say you ` +
  `looked at, found, clicked or changed anything. Answer in the language the user speaks.`

/**
 * GPT-Live 1.2 over its WebSocket, voice only: the screen goes to GPT-Live only over WebRTC,
 * which this app does not carry. One fixed `session.start` with `store: false`; the session
 * listens and speaks at the same time on its own.
 */
export async function connectOpenAILive(
  config: LiveConfig,
  key: string,
  signal: AbortSignal,
  events: Events,
  socket: KeyedSocketFactory = openKeyedSocket,
) {
  let hushUntil = 0
  let muted = false
  const captions = captionLines(events)
  const channel = await connectSocket(
    config,
    socket(url, { authorization: `Bearer ${key}` }),
    signal,
    events,
    {
      start: () => ({
        type: 'session.start',
        session: {
          model: OPENAI_LIVE_MODEL,
          instructions: openaiLiveInstructions,
          audio: { format: { type: 'audio/pcm', rate: playbackRate } },
          store: false,
        },
      }),
      input(message, wire) {
        if (message.type === 'error') {
          const code = asObject(message.error).code

          if (code === 'invalid_api_key' || code === 'unauthorized') wire.invalidKey()
          else wire.disconnected()

          return
        }
        if (message.type === 'session.started') wire.ready()
        if (message.type === 'session.closed') wire.disconnected()
        if (message.type === 'session.input_transcript.delta') captions.add('user', message.delta)
        if (message.type === 'session.output_transcript.delta' && Date.now() >= hushUntil)
          captions.add('model', message.delta)
        if (message.type === 'session.output_audio.delta' && Date.now() >= hushUntil) {
          const bytes = decodeAudio(message.delta)

          if (bytes) {
            wire.audio(bytes)
            // No end-of-speech event: speaking ends when the queued audio has played.
            wire.done()
          }
        }
      },
    },
  )

  return {
    audio(bytes: Uint8Array) {
      if (muted) {
        muted = false
        channel.send({ type: 'session.input_audio.unmute' })
      }

      return channel.send({ type: 'session.input_audio.append', audio: pcm24(bytes) })
    },
    frame: () => false,
    mute() {
      muted = true
      channel.send({ type: 'session.input_audio.mute' })
    },
    interrupt() {
      hushUntil = Date.now() + OPENAI_LIVE_HUSH_MS
    },
    close() {
      channel.send({ type: 'session.close' })
      channel.close()
    },
  }
}
