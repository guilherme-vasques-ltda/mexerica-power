import { SPEECH_VOICES } from '../speech-voices'

type SpeechFormat = 'mp3' | 'wav'
type RecordingFormat = 'webm' | 'ogg' | 'm4a' | 'aac' | 'mp3' | 'wav' | 'flac'

export type SpeechModel = {
  model: string
  voices: readonly string[]
  languages: readonly string[]
  voiceLanguages?: Readonly<Record<string, readonly string[]>>
  outputFormat: SpeechFormat
  maxChars: number
}

export type TranscriptionModel = {
  model: string
  languages?: readonly string[]
  audioFormats: readonly RecordingFormat[]
  maxBytes: number
  maxSeconds?: number
}

const qwenLanguages = [
  'zh',
  'en',
  'fr',
  'de',
  'ja',
  'ko',
  'ru',
  'pt',
  'th',
  'id',
  'vi',
  'es',
  'it',
  'ms',
  'fil',
  'ar',
]
const qwenPlusVoices = [
  'xunanchuan_v3.1',
  'longanlingxin_v3.1',
  'longanhuan_v3.1',
  'longanfengyue_v3.1',
]
const elevenLanguages = [
  'en',
  'pt',
  'es',
  'fr',
  'de',
  'it',
  'pl',
  'uk',
  'ru',
  'ja',
  'ko',
  'zh',
  'hi',
  'ar',
]
const elevenRouterVoices = [
  'george',
  'sarah',
  'adam',
  'alice',
  'bella',
  'bill',
  'brian',
  'callum',
  'charlie',
  'chris',
  'daniel',
  'eric',
  'harry',
  'jessica',
  'laura',
  'liam',
  'lily',
  'matilda',
  'river',
  'roger',
  'will',
]
const elevenGatewayVoices = ['hpp4J3VqNfWAUOO0d1Us', 'CwhRBWXzGAHq8TQ4Fs17']
const geminiLanguages = ['en', 'pt', 'es', 'fr', 'de', 'it', 'hi', 'ja', 'ko', 'zh']
const appAudioFormats = ['webm', 'ogg', 'm4a', 'aac', 'mp3', 'wav', 'flac'] as const
const openaiFile = {
  model: 'openai/gpt-transcribe',
  audioFormats: ['webm', 'ogg', 'm4a', 'mp3', 'wav', 'flac'],
  maxBytes: 25_000_000,
} as const satisfies TranscriptionModel
const elevenFile = {
  model: 'elevenlabs/scribe-v2',
  languages: elevenLanguages,
  audioFormats: appAudioFormats,
  maxBytes: 25_000_000,
} as const satisfies TranscriptionModel

export const openRouterSpeech = [
  {
    model: 'qwen/qwen-audio-3.1-tts-plus',
    voices: qwenPlusVoices,
    languages: qwenLanguages,
    outputFormat: 'mp3',
    maxChars: 4_000,
  },
  {
    model: 'qwen/qwen3-tts-1.7b',
    voices: ['vivian', 'serena', 'uncle_fu', 'dylan', 'eric', 'ryan', 'aiden', 'ono_anna', 'sohee'],
    languages: ['zh', 'en', 'ja', 'ko', 'de', 'fr', 'ru', 'es', 'it', 'pt'],
    outputFormat: 'mp3',
    maxChars: 4_000,
  },
  {
    model: 'qwen/qwen-audio-3.1-tts-flash',
    voices: [
      'qwen-audio-3.1-tts-flash-aurora_pt_br',
      'qwen-audio-3.1-tts-flash-farol_pt',
      'longanlingxin_v3.1',
      'xunanchuan_v3.1',
      'Eric_v3.1',
      'Emily_v3.1',
      'qwen-audio-3.1-tts-flash-albor_es',
      'qwen-audio-3.1-tts-flash-brisa_es_mx',
    ],
    languages: ['pt-BR', 'pt', 'en', 'zh', 'es', 'es-MX', 'ja', 'ko', 'fr', 'de', 'it', 'vi', 'id'],
    voiceLanguages: {
      'qwen-audio-3.1-tts-flash-aurora_pt_br': ['pt-BR'],
      'qwen-audio-3.1-tts-flash-farol_pt': ['pt'],
      'qwen-audio-3.1-tts-flash-albor_es': ['es'],
      'qwen-audio-3.1-tts-flash-brisa_es_mx': ['es-MX'],
    },
    outputFormat: 'mp3',
    maxChars: 4_000,
  },
  ...['elevenlabs/eleven-v4', 'elevenlabs/eleven-v4-turbo'].map((model) => ({
    model,
    voices: elevenRouterVoices,
    languages: elevenLanguages,
    outputFormat: 'mp3' as const,
    maxChars: 4_000,
  })),
  {
    model: 'google/gemini-3.8-flash-tts',
    voices: SPEECH_VOICES.google.voices,
    languages: geminiLanguages,
    outputFormat: 'wav',
    maxChars: 4_000,
  },
] as const satisfies readonly SpeechModel[]

export const openRouterTranscription = [
  {
    model: 'qwen/qwen-audio-3.1-asr-flash',
    languages:
      'zh en ja ko vi th id ms fil hi ar fr de es pt ru it nl sv da fi no el pl cs hu ro bg hr sk tr'.split(
        ' ',
      ),
    audioFormats: appAudioFormats,
    maxBytes: 25_000_000,
  },
  {
    model: 'qwen/qwen3-asr-1.7b',
    languages:
      'zh en yue ar fr de es pt id it ko ru th vi ja tr hi ms nl sv da fi pl cs fil fa el ro hu mk'.split(
        ' ',
      ),
    audioFormats: ['wav'],
    maxBytes: 14 * 1024 * 1024,
  },
  {
    model: 'deepgram/nova-3',
    languages: ['en', 'pt', 'es', 'fr', 'de', 'it', 'ja', 'ko', 'zh', 'pl', 'ru', 'uk'],
    audioFormats: appAudioFormats,
    maxBytes: 25_000_000,
  },
  openaiFile,
  elevenFile,
] as const satisfies readonly TranscriptionModel[]

export const qwenSpeech = [
  {
    model: 'qwen-audio-4-tts',
    voices: [
      'longanlingxin_v4',
      'longanhuan_v4',
      'suyuan_v4',
      'xunanchuan_v4',
      'chenzhaoyang_v4',
      'liangmoheng_v4',
      'Claire_v4',
      'Ethan_v4',
    ],
    languages: [
      'pt-BR',
      'pt',
      'en',
      'es',
      'fr',
      'de',
      'it',
      'ja',
      'ko',
      'zh',
      'ru',
      'id',
      'th',
      'vi',
    ],
    outputFormat: 'mp3',
    maxChars: 4_000,
  },
] as const satisfies readonly SpeechModel[]

/** Up to five minutes, in a JSON body of at most 10 MB with the recording in Base64. */
export const qwenTranscription = [
  {
    model: 'qwen-audio-4-asr',
    languages: ['pt', 'en', 'es', 'fr', 'de', 'it', 'ja', 'ko', 'zh', 'hi', 'ru', 'pl', 'id', 'th'],
    audioFormats: appAudioFormats,
    maxBytes: 7_000_000,
    maxSeconds: 300,
  },
] as const satisfies readonly TranscriptionModel[]

export const vercelSpeech = [
  ...['elevenlabs/eleven-v4', 'elevenlabs/eleven-v4-turbo'].map((model) => ({
    model,
    voices: elevenGatewayVoices,
    languages: elevenLanguages,
    outputFormat: 'mp3' as const,
    maxChars: 4_000,
  })),
  ...['google/gemini-3.8-flash-tts', 'google/gemini-3.8-flash-lite-tts'].map((model) => ({
    model,
    voices: SPEECH_VOICES.google.voices,
    languages: geminiLanguages,
    outputFormat: 'wav' as const,
    maxChars: 4_000,
  })),
] as const satisfies readonly SpeechModel[]

export const vercelTranscription = [
  openaiFile,
  elevenFile,
  {
    model: 'microsoft/mai-transcribe-2',
    languages: ['en', 'pt', 'es', 'fr', 'de', 'it', 'ja', 'ko', 'zh'],
    audioFormats: ['wav', 'mp3', 'flac', 'ogg'],
    maxBytes: 25_000_000,
  },
] as const satisfies readonly TranscriptionModel[]

const fluxVoices = {
  'flux-bianca-pt': ['pt-BR'],
  'flux-bruno-pt': ['pt-BR'],
  'flux-artur-pt': ['pt-PT'],
  'flux-benedita-pt': ['pt-PT'],
  'flux-haley-en': ['en'],
  'flux-alexis-en': ['en'],
}

export const deepgramSpeech = [
  {
    model: 'flux-tts',
    voices: Object.keys(fluxVoices),
    languages: ['pt-BR', 'pt-PT', 'en'],
    voiceLanguages: fluxVoices,
    outputFormat: 'mp3',
    maxChars: 2_000,
  },
  {
    model: 'aura-2',
    voices: ['aura-2-thalia-en', 'aura-2-selena-es'],
    languages: ['en', 'es'],
    voiceLanguages: { 'aura-2-thalia-en': ['en'], 'aura-2-selena-es': ['es'] },
    outputFormat: 'mp3',
    maxChars: 2_000,
  },
] as const satisfies readonly SpeechModel[]
