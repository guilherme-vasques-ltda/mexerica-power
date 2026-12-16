// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { asObject, connectSocket, decodeAudio, openSocket, pcmRate } from './live-transport.ts'
import type { Events, SocketFactory } from './live-transport.ts'
import { liveInstructions, toolCall, toolSchema } from './live-tools-schema.ts'
import type { LiveConfig } from '../../../../../../packages/skyberga/src/v1.4.ts'

const model = 'models/gemini-4-live'

export async function geminiClientToken(key: string, signal: AbortSignal, send = fetch) {
  const now = Date.now()
  const response = await send('https://generativelanguage.googleapis.com/v1beta/auth_tokens', {
    method: 'POST',
    redirect: 'error',
    cache: 'no-store',
    signal,
    headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
    body: JSON.stringify({
      uses: 1,
      newSessionExpireTime: new Date(now + 60_000).toISOString(),
      expireTime: new Date(now + 6 * 60_000).toISOString(),
      bidiGenerateContentSetup: {
        model,
        generationConfig: { responseModalities: ['AUDIO'] },
      },
    }),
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
  let ready = false
  const channel = await connectSocket(config, socket(url.href), signal, events, {
    start: () => ({
      setup: {
        model,
        generationConfig: { responseModalities: ['AUDIO'] },
        systemInstruction: { parts: [{ text: liveInstructions }] },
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
        wire.ready()
      }
      if (!ready) return
      if (message.goAway) return wire.disconnected()
      const content = asObject(message.serverContent)

      if (content.interrupted) wire.voice()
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
              .then((ok) =>
                wire.send({
                  toolResponse: {
                    functionResponses: [{ id: call.id, name: call.tool, response: { ok } }],
                  },
                }),
              )
              .catch(() => undefined)
        }
    },
  })

  return {
    audio: (bytes: Uint8Array) =>
      channel.send({
        realtimeInput: {
          audio: {
            data: Buffer.from(bytes).toString('base64'),
            mimeType: 'audio/pcm;rate=' + String(pcmRate),
          },
        },
      }),
    frame: (bytes: Uint8Array) =>
      channel.send({
        realtimeInput: {
          video: { data: Buffer.from(bytes).toString('base64'), mimeType: 'image/jpeg' },
        },
      }),
    mute: () => {
      channel.send({ realtimeInput: { audioStreamEnd: true } })
    },
    interrupt() {
      interrupted = responding
    },
    close: () => channel.close(),
  }
}
