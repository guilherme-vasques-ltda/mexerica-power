// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  asObject,
  captionLines,
  connectSocket,
  decodeAudio,
  openSocket,
  pcmRate,
} from './live-transport.ts'
import type { Events, SocketFactory } from './live-transport.ts'
import { liveInstructions, toolInstructions } from './live-instructions.ts'
import { toolCall, toolSchema } from './live-tools-schema.ts'
import type { LiveConfig } from '../../../../../../packages/skyberga/src/v1.4.ts'
import {
  GEMINI_LIVE_SETUP,
  geminiLiveTokenBody,
} from '../../../../../../packages/skyberga/src/live-gemini.ts'

/** Connections opened back to back without one reaching setup before Live gives up. */
export const GEMINI_RESUME_TRIES = 3
/** The provider closes a session after 120 s with no client message; stay well under it. */
export const GEMINI_KEEPALIVE_MS = 45_000
const silence = Buffer.alloc((pcmRate / 10) * 2).toString('base64')

export async function geminiClientToken(key: string, signal: AbortSignal, send = fetch) {
  const response = await send('https://generativelanguage.googleapis.com/v1beta/auth_tokens', {
    method: 'POST',
    redirect: 'error',
    cache: 'no-store',
    signal,
    headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
    body: JSON.stringify(geminiLiveTokenBody(Date.now())),
  })
  const body = asObject(await response.json().catch(() => null))
  const details = asObject(body.error).details
  const invalid =
    response.status === 401 ||
    response.status === 403 ||
    (response.status === 400 &&
      Array.isArray(details) &&
      details.some((detail: unknown) => asObject(detail).reason === 'API_KEY_INVALID'))

  return { invalid, token: response.ok ? body.name : null }
}

type Channel = { send(value: unknown): boolean; close(): void }

/**
 * One Gemini Live session over as many connections as it needs. The token is reused, and the
 * last resumption handle the provider gave carries the conversation to the next connection, when
 * the provider says it is going away or the connection drops. Without a handle, or after
 * GEMINI_RESUME_TRIES failed tries in a row, Live stops as before. After a pause it starts from the
 * handle of before; one the provider no longer takes gives way to a new conversation.
 */
export async function connectGemini(
  config: LiveConfig,
  token: string,
  signal: AbortSignal,
  events: Events,
  socket: SocketFactory = openSocket,
) {
  const url = new URL(
    'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained',
  )

  url.searchParams.set('access_token', token)
  let interrupted = false
  let responding = false
  let handle = events.previous ?? null
  let channel: Channel | null = null
  let resuming = false
  let ended = false
  let lastSent = Date.now()
  let tries = 0
  const captions = captionLines(events)
  const keepalive = setInterval(() => {
    if (Date.now() - lastSent >= GEMINI_KEEPALIVE_MS)
      send({
        realtimeInput: { audio: { data: silence, mimeType: 'audio/pcm;rate=' + String(pcmRate) } },
      })
  }, GEMINI_KEEPALIVE_MS / 3)

  keepalive.unref?.()
  const end = () => {
    if (ended) return
    ended = true
    clearInterval(keepalive)
    channel?.close()
    channel = null
  }
  const send = (value: unknown) => {
    const sent = !!channel && channel.send(value)

    if (sent) lastSent = Date.now()

    return sent
  }

  const active = () => !ended && !signal.aborted

  async function resume() {
    if (ended || resuming || signal.aborted) return
    resuming = true
    channel?.close()
    channel = null
    interrupted = false
    responding = false
    events.done()
    while (active() && handle && tries < GEMINI_RESUME_TRIES) {
      tries++
      try {
        channel = await open(handle)
        resuming = false

        return
      } catch {
        // Try again with the same handle until the tries run out.
      }
    }
    resuming = false
    end()
    if (!signal.aborted) events.disconnected()
  }

  function open(previous: string | null) {
    let ready = false

    return connectSocket(
      config,
      socket(url.href),
      signal,
      {
        ...events,
        disconnected: () => {
          if (ready) void resume()
        },
      },
      {
        start: () => ({
          setup: {
            ...GEMINI_LIVE_SETUP,
            sessionResumption: previous ? { handle: previous } : {},
            systemInstruction: { parts: [{ text: `${liveInstructions} ${toolInstructions}` }] },
            tools: [{ functionDeclarations: toolSchema }],
          },
        }),
        input(message, wire) {
          if (message.error) {
            const error = asObject(message.error)

            if (error.code === 401 || error.code === 403 || error.status === 'UNAUTHENTICATED')
              wire.invalidKey()
            else wire.disconnected()

            return
          }
          if (message.setupComplete) {
            ready = true
            tries = 0
            wire.ready()
          }
          if (!ready) return
          const update = asObject(message.sessionResumptionUpdate)

          if (
            update.resumable === true &&
            typeof update.newHandle === 'string' &&
            /^[\w./~+=-]{1,2048}$/.test(update.newHandle)
          ) {
            handle = update.newHandle
            events.remember?.(handle)
          }
          if (message.goAway) return void resume()
          const content = asObject(message.serverContent)

          if (content.interrupted) wire.voice()
          captions.add('user', asObject(content.inputTranscription).text)
          captions.add('model', asObject(content.outputTranscription).text)
          const parts = asObject(content.modelTurn).parts

          if (Array.isArray(parts) && !interrupted && !content.interrupted) {
            for (const part of parts as unknown[]) {
              const pcm = asObject(asObject(part).inlineData)

              if (
                typeof pcm.mimeType !== 'string' ||
                !/^audio\/pcm(?:;rate=24000)?$/.test(pcm.mimeType)
              )
                continue
              const bytes = decodeAudio(pcm.data)

              if (bytes) {
                responding = true
                wire.audio(bytes)
              }
            }
          }
          if (content.turnComplete || content.interrupted) {
            captions.end()
            interrupted = false
            responding = false
            wire.done()
          }
          if (message.toolCallCancellation) wire.voice()
          const calls = asObject(message.toolCall).functionCalls

          if (!interrupted && Array.isArray(calls))
            for (const value of calls as unknown[]) {
              const input = asObject(value)
              const call = toolCall(input.id, input.name, input.args)

              if (call)
                void wire
                  .tool(call)
                  .then((response) =>
                    send({
                      toolResponse: {
                        functionResponses: [{ id: call.id, name: call.tool, response }],
                      },
                    }),
                  )
                  .catch(() => undefined)
            }
        },
      },
    )
  }

  try {
    channel = await open(handle).catch((error: unknown) => {
      if (!handle || !active()) throw error
      handle = null
      events.remember?.(null)

      return open(null)
    })
  } catch (error) {
    end()
    throw error
  }
  signal.addEventListener('abort', end, { once: true })

  return {
    audio: (bytes: Uint8Array) =>
      send({
        realtimeInput: {
          audio: {
            data: Buffer.from(bytes).toString('base64'),
            mimeType: 'audio/pcm;rate=' + String(pcmRate),
          },
        },
      }),
    frame: (bytes: Uint8Array) =>
      send({
        realtimeInput: {
          video: { data: Buffer.from(bytes).toString('base64'), mimeType: 'image/jpeg' },
        },
      }),
    tell: (text: string) => send({ realtimeInput: { text } }),
    mute: () => {
      send({ realtimeInput: { audioStreamEnd: true } })
    },
    interrupt() {
      interrupted = responding
    },
    close: end,
  }
}
