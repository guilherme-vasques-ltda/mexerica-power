// Turns a recording into text in a process of its own: a crash in the native engine never reaches
// the app, and ending the process gives back the memory the model takes. Its first argument is the
// model's folder. It opens no connection.
import path from 'node:path'

import { OfflineRecognizer, Vad } from 'sherpa-onnx-node'

import type { WorkerReply, WorkerRequest } from './engine.ts'

const RATE = 16_000
/** The RIFF header the window writes before the samples (voice/muse-wav.ts). */
const HEADER_BYTES = 44
const WINDOW = 512
/** Up to here a take with speech is read whole; a longer one is read speech by speech. */
const WHOLE_SECONDS = 30
const LONGEST_SPEECH_SECONDS = 25

const dir = process.argv[2] ?? ''
const file = (name: string) => path.join(dir, name)

const recognizer = new OfflineRecognizer({
  featConfig: { sampleRate: RATE, featureDim: 80 },
  modelConfig: {
    transducer: {
      encoder: file('encoder.int8.onnx'),
      decoder: file('decoder.int8.onnx'),
      joiner: file('joiner.int8.onnx'),
    },
    tokens: file('tokens.txt'),
    modelType: 'nemo_transducer',
    numThreads: 4,
    provider: 'cpu',
  },
})

/** The window's WAV (mono, 16-bit) as the numbers the engine reads. */
function samplesOf(wav: Uint8Array): Float32Array {
  const view = new DataView(wav.buffer, wav.byteOffset + HEADER_BYTES, wav.length - HEADER_BYTES)

  return Float32Array.from(
    { length: Math.floor(view.byteLength / 2) },
    (_, at) => view.getInt16(at * 2, true) / 0x80_00,
  )
}

const read = (samples: Float32Array) => {
  const stream = recognizer.createStream()

  stream.acceptWaveform({ samples, sampleRate: RATE })
  recognizer.decode(stream)

  return recognizer.getResult(stream).text.trim()
}

/** The text, or none when the filter finds no speech: the model makes words up from noise. */
function transcribe(wav: Uint8Array): string {
  const samples = samplesOf(wav)
  const whole = samples.length <= WHOLE_SECONDS * RATE
  const vad = new Vad(
    {
      sileroVad: {
        model: file('silero_vad.onnx'),
        minSpeechDuration: 0.25,
        maxSpeechDuration: LONGEST_SPEECH_SECONDS,
        windowSize: WINDOW,
      },
      sampleRate: RATE,
      numThreads: 1,
      provider: 'cpu',
    },
    LONGEST_SPEECH_SECONDS * 2,
  )
  const said: string[] = []
  const drain = () => {
    // `front(false)` copies: Electron refuses memory it does not own.
    for (; !vad.isEmpty(); vad.pop()) said.push(whole ? '' : read(vad.front(false).samples))
  }

  for (let at = 0; at + WINDOW <= samples.length; at += WINDOW) {
    vad.acceptWaveform(samples.subarray(at, at + WINDOW))
    drain()
  }
  vad.flush()
  drain()
  if (whole) return said.length > 0 ? read(samples) : ''

  return said.filter(Boolean).join(' ')
}

process.parentPort.on('message', ({ data }: { data: WorkerRequest }) => {
  let reply: WorkerReply

  try {
    reply = { id: data.id, text: transcribe(data.wav) }
  } catch {
    reply = { id: data.id }
  }
  process.parentPort.postMessage(reply)
})
