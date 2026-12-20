import { gatherSample, LIVE_PREVIEW_RATE, parseEvent, record } from './live-sample'
import {
  connectProviderSocket,
  googleLiveTarget,
  openaiLiveTarget,
  providerFailed,
  providerSocketError,
  socketText,
} from './provider-socket'
import { withDelivery } from './voice-tuning'

import type { LiveEvent } from './live-sample'
import type { OpenProviderSocket, ProviderSocket } from './provider-socket'
import type { Delivery } from './voice-tuning'

/** GPT-Live has no end-of-speech event: its sample ends once the audio has paused this long. */
const OPENAI_QUIET_MS = 1_200
/** How long a closing GPT-Live session may take to confirm before its socket is closed anyway. */
const OPENAI_CLOSE_WAIT_MS = 2_000
/** GPT-Live listens all the time, so it gets silence in pieces of this length while it speaks. */
const SILENCE_MS = 100
const SILENCE = Buffer.alloc((LIVE_PREVIEW_RATE / 1000) * SILENCE_MS * 2).toString('base64')

const SAY_IT =
  'Read the given text aloud exactly as written, in its language, warmly and naturally. Say nothing else.'

/** What a sample says and how: the model, the voice, the sentence and the call's language tag. */
export type LiveSampleChoice = {
  model: string
  voice: string
  sentence: string
  language: string
} & Delivery

type SampleUsage = { started: () => void; billed: (seconds: number) => void }

export type SpeakLive = (
  open: OpenProviderSocket,
  key: string,
  choice: LiveSampleChoice,
  maxBytes: number,
  signal?: AbortSignal,
  usage?: SampleUsage,
) => Promise<Uint8Array>

function readBilled(event: LiveEvent, usage?: SampleUsage) {
  const seconds = record(event.usage)?.seconds

  if (typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0) usage?.billed(seconds)
}

/** Ends a GPT-Live session the documented way, waits briefly for `session.closed`, then closes. */
function closeOpenAISession(socket: ProviderSocket, usage?: SampleUsage): Promise<void> {
  return new Promise((resolve) => {
    let closed = false
    const close = () => {
      if (closed) return
      closed = true
      clearTimeout(timer)
      try {
        socket.close()
      } catch {
        // already closed
      }
      resolve()
    }
    const timer = setTimeout(close, OPENAI_CLOSE_WAIT_MS)

    socket.addEventListener('message', ({ data }) => {
      const text = socketText(data)
      const event = text === undefined ? null : parseEvent(text)

      if (event?.type === 'session.closed') {
        readBilled(event, usage)
        close()
      }
    })
    socket.addEventListener('close', close)
    try {
      socket.send(JSON.stringify({ type: 'session.close' }))
    } catch {
      close()
    }
  })
}

/**
 * Has GPT-Live say one sentence in the picked voice, the way it would on a call, and returns it as
 * WAV. The session is never stored; the sentence goes in as a developer message, silence plays as
 * the microphone, and the sample ends when the audio pauses (GPT-Live has no end event) or at the
 * ceiling. A failure while the socket opens leaves the key in doubt (see `connectProviderSocket`).
 */
export const speakWithOpenAILive: SpeakLive = async (
  open,
  key,
  choice,
  maxBytes,
  signal,
  usage,
) => {
  const socket = await connectProviderSocket(open, openaiLiveTarget(key), undefined, signal)
  let quiet: (() => void) | undefined
  const { sample, done } = gatherSample(socket, maxBytes, signal, (event, sample) => {
    if (event.type === 'error') sample.fail(providerSocketError(event))
    else if (event.type === 'session.closed') {
      readBilled(event, usage)
      sample.fail(providerFailed())
    } else if (event.type === 'session.started') {
      usage?.started()
      const listen = () => {
        sample.send({ type: 'session.input_audio.append', audio: SILENCE })
        sample.after(SILENCE_MS, listen)
      }

      listen()
    } else if (event.type === 'session.output_audio.delta' && typeof event.delta === 'string') {
      sample.add(event.delta)
      quiet?.()
      quiet = sample.after(OPENAI_QUIET_MS, sample.end)
    }
  })

  sample.send({
    type: 'session.start',
    session: {
      model: choice.model,
      instructions: withDelivery(SAY_IT, choice),
      audio: {
        format: { type: 'audio/pcm', rate: LIVE_PREVIEW_RATE },
        output: { voice: choice.voice },
      },
      delegation: { type: 'client' },
      input: [{ role: 'developer', content: [{ type: 'input_text', text: choice.sentence }] }],
      store: false,
    },
  })
  const wav = await done

  await closeOpenAISession(socket, usage)

  return wav
}

/** The base64 PCM pieces of one Gemini Live answer, in order. */
const geminiAudio = (content: LiveEvent): string[] => {
  const parts = record(content.modelTurn)?.parts

  return (Array.isArray(parts) ? parts : []).flatMap((part) => {
    const inline = record(record(part)?.inlineData)
    const type = inline?.mimeType

    return typeof inline?.data === 'string' &&
      (type === undefined || (typeof type === 'string' && type.startsWith('audio/pcm')))
      ? [inline.data]
      : []
  })
}

/**
 * Has Gemini Live say one sentence in the picked voice and language and returns it as WAV: `setup`,
 * then the sentence as one complete turn once `setupComplete` arrives, and the audio until
 * `turnComplete`. A failure while the socket opens leaves the key in doubt.
 */
export const speakWithGeminiLive: SpeakLive = async (
  open,
  key,
  choice,
  maxBytes,
  signal,
  usage,
) => {
  const socket = await connectProviderSocket(open, googleLiveTarget(key), undefined, signal)
  const { sample, done } = gatherSample(socket, maxBytes, signal, (event, sample) => {
    if (event.setupComplete !== undefined) {
      usage?.started()
      sample.send({
        clientContent: {
          turns: [{ role: 'user', parts: [{ text: choice.sentence }] }],
          turnComplete: true,
        },
      })

      return
    }
    const content = record(event.serverContent)

    if (!content) return
    for (const piece of geminiAudio(content)) sample.add(piece)
    if (content.turnComplete === true) sample.end()
  })

  sample.send({
    setup: {
      model: `models/${choice.model}`,
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: choice.voice } },
          languageCode: choice.language,
        },
      },
      systemInstruction: { parts: [{ text: SAY_IT }] },
    },
  })
  const wav = await done

  try {
    socket.close()
  } catch {
    // already closed
  }

  return wav
}
