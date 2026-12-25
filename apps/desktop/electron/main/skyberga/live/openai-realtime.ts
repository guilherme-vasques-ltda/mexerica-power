// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  asObject,
  captionLines,
  connectSocket,
  decodeAudio,
  openSocket,
  playbackRate,
} from './live-transport.ts'
import type { Events, SocketFactory } from './live-transport.ts'
import { liveInstructions, toolInstructions } from './live-instructions.ts'
import { toolCall, toolSchema } from './live-tools-schema.ts'
import type { LiveConfig } from '../../../../../../packages/skyberga/src/v1.4.ts'

const model = 'gpt-realtime-2.1'
const transcriber = 'gpt-live-transcribe'
const format = { type: 'audio/pcm', rate: playbackRate }

export async function openaiClientSecret(key: string, signal: AbortSignal, send = fetch) {
  const response = await send('https://api.openai.com/v1/realtime/client_secrets', {
    method: 'POST',
    redirect: 'error',
    cache: 'no-store',
    signal,
    headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
    body: JSON.stringify({
      expires_after: { anchor: 'created_at', seconds: 60 },
      session: { type: 'realtime', model },
    }),
  })

  return {
    status: response.status,
    token: response.ok ? asObject(await response.json()).value : null,
  }
}

// OpenAI only accepts 24 kHz. Resample native 16 kHz PCM at the provider boundary.
export function pcm24(bytes: Uint8Array) {
  const input = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const samples = bytes.length / 2
  const output = Buffer.alloc(Math.floor(samples * 1.5) * 2)

  for (let i = 0; i < output.length / 2; i++) {
    const position = (i * 2) / 3
    const left = Math.floor(position)
    const a = input.getInt16(left * 2, true)
    const b = input.getInt16(Math.min(samples - 1, left + 1) * 2, true)

    output.writeInt16LE(Math.round(a + (b - a) * (position - left)), i * 2)
  }
  const encoded = output.toString('base64')

  output.fill(0)

  return encoded
}

export async function connectOpenAI(
  config: LiveConfig,
  token: string,
  signal: AbortSignal,
  events: Events,
  socket: SocketFactory = openSocket,
) {
  let responding = false
  let interrupted = false
  let ready = false
  const waiting: string[] = []
  const captions = captionLines(events)
  const channel = await connectSocket(
    config,
    socket('wss://api.openai.com/v1/realtime?model=' + model, [
      'realtime',
      'openai-insecure-api-key.' + token,
    ]),
    signal,
    events,
    {
      start: () => ({
        type: 'session.update',
        session: {
          type: 'realtime',
          instructions: `${liveInstructions} ${toolInstructions}`,
          output_modalities: [config.voiceEnabled ? 'audio' : 'text'],
          ...(config.voiceEnabled
            ? {
                audio: {
                  input: {
                    format,
                    transcription: { model: transcriber },
                    turn_detection: { type: 'server_vad', interrupt_response: true },
                  },
                  output: { format },
                },
              }
            : {}),
          tools: toolSchema.map((tool) => ({
            ...tool,
            type: 'function',
            parameters: { ...tool.parameters, additionalProperties: false },
          })),
        },
      }),
      input(message, wire) {
        if (message.type === 'session.updated') {
          ready = true
          wire.ready()
        }
        if (message.type === 'error') {
          const error = asObject(message.error)

          if (error.code === 'invalid_api_key') wire.invalidKey()
          else if (
            error.code !== 'response_cancel_not_active' &&
            error.code !== 'conversation_already_has_active_response'
          )
            wire.disconnected()

          return
        }
        if (!ready) return
        if (message.type === 'response.created') {
          responding = true
          interrupted = false
        }
        if (message.type === 'input_audio_buffer.speech_started') wire.voice()
        if (message.type === 'conversation.item.input_audio_transcription.completed')
          captions.add('user', message.transcript, true)
        if (!interrupted) {
          if (
            message.type === 'response.output_audio_transcript.delta' ||
            message.type === 'response.output_text.delta'
          )
            captions.add('model', message.delta)
          if (message.type === 'response.output_audio_transcript.done')
            captions.add('model', message.transcript, true)
          if (message.type === 'response.output_text.done')
            captions.add('model', message.text, true)
        }
        if (message.type === 'response.done') {
          captions.end()
          responding = false
          interrupted = false
          wire.done()
          if (waiting.length > 0) say(waiting.splice(0).join('\n'))
        }
        if (message.type === 'response.output_audio.delta' && !interrupted) {
          const bytes = decodeAudio(message.delta)

          if (bytes) wire.audio(bytes)
        }
        if (message.type !== 'response.function_call_arguments.done' || interrupted) return
        const args = message.arguments

        if (typeof args !== 'string' || args.length > 1024) return
        let input: unknown

        try {
          input = JSON.parse(args) as unknown
        } catch {
          return
        }
        const call = toolCall(message.call_id, message.name, input)

        if (call)
          void wire
            .tool(call)
            .then((outcome) => {
              if (
                wire.send({
                  type: 'conversation.item.create',
                  item: {
                    type: 'function_call_output',
                    call_id: call.id,
                    output: JSON.stringify(outcome),
                  },
                })
              )
                wire.send({ type: 'response.create' })
            })
            .catch(() => undefined)
      },
    },
  )

  function say(text: string) {
    return (
      channel.send({
        type: 'conversation.item.create',
        item: { type: 'message', role: 'system', content: [{ type: 'input_text', text }] },
      }) && channel.send({ type: 'response.create' })
    )
  }

  return {
    /** One answer at a time: it waits for the one in course. */
    tell(text: string) {
      if (!responding) return say(text)
      waiting.push(text)

      return true
    },
    audio: (bytes: Uint8Array) =>
      channel.send({
        type: 'input_audio_buffer.append',
        audio: pcm24(bytes),
      }),
    frame: (bytes: Uint8Array) => {
      const queued = channel.send({
        type: 'conversation.item.create',
        item: {
          type: 'message',
          role: 'user',
          content: [
            {
              type: 'input_image',
              image_url: 'data:image/jpeg;base64,' + Buffer.from(bytes).toString('base64'),
            },
          ],
        },
      })

      if (queued && !config.voiceEnabled && !responding) channel.send({ type: 'response.create' })

      return queued
    },
    mute: () => {
      channel.send({ type: 'input_audio_buffer.clear' })
    },
    interrupt() {
      if (!responding || interrupted) return
      interrupted = true
      channel.send({ type: 'response.cancel' })
    },
    close: () => channel.close(),
  }
}
