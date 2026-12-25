// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { duplexBillingEvent } from './duplex-usage.ts'
import { duplexInstructions, guardedTool } from './live-deadline.ts'
import { liveInstructions } from './live-instructions.ts'
import { readTool, toolCall, toolSchema } from './live-tools-schema.ts'
import {
  asObject,
  captionLines,
  connectSocket,
  decodeAudio,
  openSocket,
  pcmRate,
} from './live-transport.ts'

import type { LiveConfig } from '../../../../../../packages/skyberga/src/v1.4.ts'
import type { Events, SocketFactory } from './live-transport.ts'

export const GEMINI_DUPLEX_MODEL = 'gemini-live-duplex-1'
const api = 'https://generativelanguage.googleapis.com/v1beta/interactions'

/** Inference stalls, and the session ends after 60 s, unless audio keeps coming: pad with silence. */
export const DUPLEX_SILENCE_MS = 100
const silence = Buffer.alloc((pcmRate / 1000) * DUPLEX_SILENCE_MS * 2).toString('base64')

/** Model audio runs ahead of playback by a few seconds; after Esc, what is already queued is dropped. */
export const DUPLEX_HUSH_MS = 2500
const RECONNECT_TRIES = 3
const TOKEN_MS = 2 * 60 * 60_000

type Fetch = typeof fetch
type Grant = { invalid: boolean; interaction: string | null; token: string | null }

async function post(send: Fetch, url: string, key: string, body: unknown, signal: AbortSignal) {
  const response = await send(url, {
    method: 'POST',
    redirect: 'error',
    cache: 'no-store',
    signal,
    headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

  return {
    status: response.status,
    ok: response.ok,
    body: asObject(await response.json().catch(() => null)),
  }
}

/**
 * Creates the session with the person's key and mints a token scoped to it. Instructions and
 * tools are fixed here: a token cannot change them later. Nothing is stored by the provider.
 * Only the read-only tools are offered, so no tool waits on an approval the model cannot see.
 */
export async function duplexSession(key: string, signal: AbortSignal, send: Fetch = fetch) {
  const created = await post(
    send,
    api,
    key,
    {
      model: GEMINI_DUPLEX_MODEL,
      store: false,
      system_instruction: `${liveInstructions} ${duplexInstructions}`,
      tools: toolSchema
        .filter((tool) => readTool(tool.name))
        .map((tool) => ({ type: 'function', ...tool })),
      generation_config: {
        thinking_level: 'low',
        audio_config: { input_stream: `audio/pcm;rate=${String(pcmRate)}` },
      },
    },
    signal,
  )
  const invalid = (status: number) => status === 400 || status === 401 || status === 403
  const id = created.body.id

  if (!created.ok || typeof id !== 'string' || !/^[\w./-]{1,256}$/.test(id))
    return { invalid: invalid(created.status), interaction: null, token: null } satisfies Grant
  const minted = await post(
    send,
    `${api}/${encodeURIComponent(id)}/auth_tokens`,
    key,
    { expire_time: new Date(Date.now() + TOKEN_MS).toISOString() },
    signal,
  )
  const token = minted.body.auth_token

  return {
    invalid: invalid(minted.status),
    interaction: id,
    token: minted.ok && typeof token === 'string' ? token : null,
  } satisfies Grant
}

/**
 * Gemini Live Duplex over the Live Interactions WebSocket. Audio streams without a break (the
 * microphone, or silence when muted); the screen goes as JPEG frames. The provider has no
 * interruption event and no tool cancellation: Esc drops the audio already queued, and every
 * tool call gets one honest answer by its deadline.
 */
export async function connectGeminiDuplex(
  config: LiveConfig,
  grant: { interaction: string; token: string },
  signal: AbortSignal,
  events: Events,
  socket: SocketFactory = openSocket,
) {
  const url = new URL('wss://generativelanguage.googleapis.com/v1beta/interactions/live')

  url.searchParams.set('auth_token', grant.token)
  type Channel = { send(value: unknown): boolean; close(): void }
  let channel: Channel | null = null
  let ended = false
  let reconnecting = false
  let epoch = 0
  let hushUntil = 0
  let lastAudio = 0
  const captions = captionLines(events)
  const speakers = new Map<unknown, 'user' | 'model'>()
  const active = () => !ended && !signal.aborted
  const send = (value: unknown) => channel?.send(value) ?? false
  const answer = guardedTool(
    (call) => events.tool(call),
    () => epoch,
  )
  const pad = setInterval(() => {
    if (Date.now() - lastAudio >= DUPLEX_SILENCE_MS * 2)
      send({ event_type: 'input.audio.append', data: silence })
  }, DUPLEX_SILENCE_MS)

  pad.unref?.()
  const end = (complete = true) => {
    if (ended) return
    ended = true
    clearInterval(pad)
    if (complete) send({ event_type: 'interaction.complete' })
    channel?.close()
    channel = null
  }

  async function reconnect() {
    if (!active() || reconnecting) return
    reconnecting = true
    channel?.close()
    channel = null
    events.done()
    for (let tries = 0; active() && tries < RECONNECT_TRIES; tries++) {
      try {
        channel = await open()
        reconnecting = false

        return
      } catch {
        // Same session and token: try again until the tries run out.
      }
    }
    reconnecting = false
    end()
    if (!signal.aborted) events.disconnected()
  }

  function open() {
    let ready = false

    return connectSocket(
      config,
      socket(url.href),
      signal,
      {
        ...events,
        disconnected: () => {
          if (ready) void reconnect()
        },
      },
      {
        start: () => ({ event_type: 'interaction.connect', id: grant.interaction }),
        input(message, wire) {
          const type = message.event_type

          if (type === 'error') {
            const code = asObject(message.error).code

            if (code === 401 || code === 403 || code === 'PERMISSION_DENIED') wire.invalidKey()
            else wire.disconnected()

            return
          }
          if (type === 'interaction.connected') {
            ready = true
            wire.ready()
          }
          if (!ready) return
          if (type === 'interaction.requires_reconnection') return void reconnect()
          const billing = duplexBillingEvent(message, grant.interaction)

          if (billing) {
            if (billing.usage) wire.duplexUsage?.(billing.usage, billing.final)
            if (billing.final) {
              end(false)
              events.disconnected()
            }

            return
          }
          if (type === 'output.audio.append' && Date.now() >= hushUntil) {
            const bytes = decodeAudio(message.data)

            if (bytes) {
              wire.audio(bytes)
              // Speech is one stream: speaking ends when the queued audio has played.
              wire.done()
            }
          }
          if (type === 'output.transcript.start' && speakers.size < 16)
            speakers.set(message.transcript_id, message.source === 'user' ? 'user' : 'model')
          if (type === 'output.transcript.stop') speakers.delete(message.transcript_id)
          const speaker = speakers.get(message.transcript_id)

          if (
            type === 'output.transcript.delta' &&
            speaker &&
            message.transcription_type !== 'interim' &&
            (speaker === 'user' || Date.now() >= hushUntil)
          )
            captions.add(speaker, message.text)
          if (type !== 'function_call') return
          const call = toolCall(message.call_id, message.name, message.arguments ?? {})

          if (!call || !readTool(call.tool)) {
            wire.send({
              event_type: 'function_result',
              call_id: message.call_id,
              name: message.name,
              is_error: true,
              result: { ok: false, status: 'failed' },
            })

            return
          }
          void answer(call).then((result) =>
            send({
              event_type: 'function_result',
              call_id: call.id,
              name: call.tool,
              is_error: !result.ok,
              result,
            }),
          )
        },
      },
    )
  }

  try {
    channel = await open()
  } catch (error) {
    end()
    throw error
  }
  signal.addEventListener('abort', () => end(false), { once: true })

  return {
    audio(bytes: Uint8Array) {
      const sent = send({
        event_type: 'input.audio.append',
        data: Buffer.from(bytes).toString('base64'),
      })

      if (sent) lastAudio = Date.now()

      return sent
    },
    frame: (bytes: Uint8Array) =>
      send({
        event_type: 'input.video.append',
        mime_type: 'image/jpeg',
        data: Buffer.from(bytes).toString('base64'),
      }),
    // Muted means silence keeps flowing: the padding takes over once the microphone stops.
    mute: () => {},
    interrupt() {
      epoch++
      hushUntil = Date.now() + DUPLEX_HUSH_MS
    },
    close: () => end(),
  }
}
