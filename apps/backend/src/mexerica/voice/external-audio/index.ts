import { AppError } from '@/lib/errors'

import {
  deepgramSpeech,
  openRouterSpeech,
  openRouterTranscription,
  qwenSpeech,
  qwenTranscription,
  vercelSpeech,
  vercelTranscription,
} from './catalog'
import {
  ask,
  assertRecording,
  base64Speech,
  bearer,
  binarySpeech,
  checkKey,
  eventSpeech,
  jsonPost,
  transcript,
} from './upstream'

import type { SpeechModel, TranscriptionModel } from './catalog'
import type { VoiceModelAdapter } from '../model-adapter-contract'

const OPENROUTER = 'https://openrouter.ai/api/v1'
const VERCEL = 'https://ai-gateway.vercel.sh'
const DEEPGRAM = 'https://api.deepgram.com'
// Keys belong to one region: this is Singapore, outside mainland China.
const QWEN = 'https://ap-southeast-1.maas.qwencloudapi.com'

function speechModel(models: readonly SpeechModel[], model: string, voice: string, text: string) {
  const found = models.find((entry) => entry.model === model && entry.voices.includes(voice))

  if (!found)
    throw new AppError(422, 'voice_choice_invalid', 'This model or voice is not available')
  if (!text.trim() || text.length > found.maxChars)
    throw new AppError(422, 'voice_text_invalid', 'Text is outside the supported length')

  return found
}

function transcriptionModel(models: readonly TranscriptionModel[], model: string) {
  const found = models.find((entry) => entry.model === model)

  if (!found) throw new AppError(422, 'voice_choice_invalid', 'This model is not available')

  return found
}

const gatewayHeaders = (key: string, model: string, kind: 'speech' | 'transcription') => ({
  ...bearer(key),
  'ai-gateway-protocol-version': '0.0.1',
  [`ai-${kind}-model-specification-version`]: '4',
  'ai-model-id': model,
})

type TranscriptionInput = Parameters<NonNullable<VoiceModelAdapter['stt']>['transcribe']>[0]

function openRouterUpload({ key, model, audio, prompt, hints }: TranscriptionInput): RequestInit {
  if (model === 'qwen/qwen3-asr-1.7b')
    return jsonPost(bearer(key), {
      model,
      input_audio: { data: Buffer.from(audio.bytes).toString('base64'), format: audio.extension },
    })

  const body = new FormData()

  body.set('model', model)
  body.set('file', new Blob([audio.bytes], { type: audio.type }), `recording.${audio.extension}`)
  if (
    hints?.language &&
    ['qwen/qwen-audio-3.1-asr-flash', 'elevenlabs/scribe-v2', 'deepgram/nova-3'].includes(model)
  )
    body.set('language', 'pt')
  if (prompt && ['qwen/qwen-audio-3.1-asr-flash', 'openai/gpt-transcribe'].includes(model))
    body.set('prompt', prompt)
  if (model === 'openai/gpt-transcribe') {
    for (const term of hints?.vocabulary ?? []) body.append('keyterms[]', term)
  }

  return { method: 'POST', headers: bearer(key), body }
}

export const voiceModelAdapters = [
  {
    provider: 'openrouter',
    checkKey: (key, upstream) => checkKey(upstream, `${OPENROUTER}/key`, bearer(key)),
    tts: {
      models: openRouterSpeech,
      async synthesize({ key, model, voice, text, upstream, signal }) {
        const { outputFormat } = speechModel(openRouterSpeech, model, voice, text)
        const response = await ask(
          upstream,
          `${OPENROUTER}/audio/speech`,
          jsonPost(bearer(key), { model, voice, input: text, response_format: outputFormat }),
          signal,
          'speech',
        )

        return binarySpeech(response, outputFormat, signal)
      },
    },
    stt: {
      models: openRouterTranscription,
      async transcribe(input) {
        const { model, audio, upstream, signal } = input
        const { audioFormats, maxBytes } = transcriptionModel(openRouterTranscription, model)

        assertRecording(audio, audioFormats, maxBytes)
        const response = await ask(
          upstream,
          `${OPENROUTER}/audio/transcriptions`,
          openRouterUpload(input),
          signal,
          'transcription',
        )

        return transcript(response, signal)
      },
    },
  },
  {
    provider: 'vercel',
    checkKey: (key, upstream) => checkKey(upstream, `${VERCEL}/v1/credits`, bearer(key)),
    tts: {
      models: vercelSpeech,
      async synthesize({ key, model, voice, text, upstream, signal }) {
        const { outputFormat } = speechModel(vercelSpeech, model, voice, text)
        const response = await ask(
          upstream,
          `${VERCEL}/v4/ai/speech-model`,
          jsonPost(gatewayHeaders(key, model, 'speech'), { text, voice, outputFormat }),
          signal,
          'speech',
        )

        return base64Speech(response, outputFormat, signal)
      },
    },
    stt: {
      models: vercelTranscription,
      async transcribe({ key, model, audio, prompt, hints, upstream, signal }) {
        const { audioFormats, maxBytes } = transcriptionModel(vercelTranscription, model)

        assertRecording(audio, audioFormats, maxBytes)
        const openai = model === 'openai/gpt-transcribe'
        const options = {
          ...(prompt ? { prompt } : {}),
          ...(hints?.language ? { languages: ['pt'] } : {}),
          ...(hints?.vocabulary.length ? { keywords: hints.vocabulary } : {}),
        }
        const response = await ask(
          upstream,
          `${VERCEL}/v4/ai/transcription-model`,
          jsonPost(gatewayHeaders(key, model, 'transcription'), {
            audio: Buffer.from(audio.bytes).toString('base64'),
            mediaType: audio.type,
            ...(openai && Object.keys(options).length
              ? { providerOptions: { openai: options } }
              : {}),
          }),
          signal,
          'transcription',
        )

        return transcript(response, signal)
      },
    },
  },
  {
    provider: 'deepgram',
    checkKey: (key, upstream) =>
      checkKey(upstream, `${DEEPGRAM}/v1/projects`, { Authorization: `Token ${key}` }),
    tts: {
      models: deepgramSpeech,
      async synthesize({ key, model, voice, text, upstream, signal }) {
        const { outputFormat } = speechModel(deepgramSpeech, model, voice, text)
        const version = model === 'flux-tts' ? 'v2' : 'v1'
        const params = new URLSearchParams({
          model: voice,
          encoding: outputFormat,
          mip_opt_out: 'true',
        })
        const response = await ask(
          upstream,
          `${DEEPGRAM}/${version}/speak?${params.toString()}`,
          jsonPost({ Authorization: `Token ${key}` }, { text }),
          signal,
          'speech',
        )

        return binarySpeech(response, outputFormat, signal)
      },
    },
  },
  {
    provider: 'qwen',
    checkKey: (key, upstream) =>
      checkKey(upstream, `${QWEN}/compatible-mode/v1/models`, bearer(key)),
    tts: {
      models: qwenSpeech,
      async synthesize({ key, model, voice, text, upstream, signal }) {
        const { outputFormat } = speechModel(qwenSpeech, model, voice, text)
        const response = await ask(
          upstream,
          `${QWEN}/api/v1/services/audio/tts/SpeechSynthesizer`,
          jsonPost(
            { ...bearer(key), 'X-DashScope-SSE': 'enable' },
            { model, input: { text, voice, format: outputFormat, sample_rate: 24_000 } },
          ),
          signal,
          'speech',
        )

        return eventSpeech(response, outputFormat, signal)
      },
    },
    stt: {
      models: qwenTranscription,
      async transcribe({ key, model, audio, hints, upstream, signal }) {
        const { audioFormats, maxBytes } = transcriptionModel(qwenTranscription, model)

        assertRecording(audio, audioFormats, maxBytes)
        const data = `data:${audio.type};base64,${Buffer.from(audio.bytes).toString('base64')}`
        const response = await ask(
          upstream,
          `${QWEN}/api/v1/services/aigc/multimodal-generation/generation`,
          jsonPost(bearer(key), {
            model,
            input: {
              messages: [
                { role: 'user', content: [{ type: 'input_audio', input_audio: { data } }] },
              ],
            },
            parameters: {
              format: audio.extension,
              acoustic_scene: 'near_field',
              ...(hints?.language ? { language_hints: ['pt'] } : {}),
              ...(hints?.vocabulary.length
                ? { vocabulary: Object.fromEntries(hints.vocabulary.map((term) => [term, 4])) }
                : {}),
            },
          }),
          signal,
          'transcription',
        )

        return transcript(response, signal)
      },
    },
  },
] satisfies readonly VoiceModelAdapter[]
