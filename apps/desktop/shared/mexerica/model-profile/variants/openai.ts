// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { rule } from './rule.ts'

const docs = 'https://developers.openai.com/api/docs/'
const modelDoc = (model: string) => `${docs}models/${model}`
const conversational = [
  'gpt-6.3-astra',
  'gpt-6.2-astra',
  'gpt-6.2-sol',
  'gpt-6.1-terra',
  'gpt-6-astra',
  'gpt-6.1-sol',
  'gpt-6-sol',
  'gpt-6-luna',
]
const chatRoutes = ['responses', 'chat-completions']
const images = ['gpt-image-2.6-flare', 'gpt-image-2.6-sunburst']
const speech = ['gpt-4o-mini-tts', 'tts-1', 'tts-1-hd']
const transcription = ['gpt-transcribe', 'whisper-1']
const live = ['gpt-live-1.2', 'gpt-live-1.1', 'gpt-live-1']
const loginConversational = ['gpt-6.2-sol', 'gpt-6.1-sol']
const login = 'https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations'
const loginModels =
  'https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference'
const deprecations = `${docs}deprecations`

export const openai = [
  ...conversational.map((model) =>
    rule(model, chatRoutes, modelDoc(model), { chat: 'yes', describe: 'yes' }),
  ),
  rule(conversational, 'responses', `${docs}guides/file-inputs`, { document: 'yes' }),
  rule(conversational, 'chat-completions', `${docs}guides/file-inputs`, {
    document: 'conditional',
  }),
  rule(conversational, 'responses', `${docs}guides/tools-web-search`, { search: 'conditional' }),
  rule(conversational, 'chat-completions', `${docs}guides/tools-web-search`, { search: 'no' }),
  rule(loginConversational, 'chatgpt-login', loginModels, { chat: 'conditional' }),
  rule(loginConversational, 'chatgpt-login', login, {
    describe: 'conditional',
    document: 'conditional',
  }),
  rule(images, 'chatgpt-login', login, { generate: 'no', edit: 'no' }),
  rule(transcription, 'chatgpt-login', login, { transcribe: 'no' }),
  ...images.flatMap((model) => [
    rule(model, 'images', modelDoc(model), { generate: 'yes', edit: 'yes', chat: 'no' }),
    rule(model, chatRoutes, modelDoc(model), { chat: 'no' }),
  ]),
  rule('gpt-transcribe', 'audio-transcriptions', modelDoc('gpt-transcribe'), { transcribe: 'yes' }),
  rule('whisper-1', 'audio-transcriptions', deprecations, { transcribe: 'conditional' }),
  ...transcription.map((model) =>
    rule(model, [...chatRoutes, 'audio-transcriptions'], modelDoc(model), { chat: 'no' }),
  ),
  ...speech.map((model) =>
    rule(model, [...chatRoutes, 'audio-speech'], modelDoc(model), { chat: 'no' }),
  ),
  rule(speech, 'audio-speech', deprecations, { speak: 'conditional' }),
  ...live.map((model) => rule(model, chatRoutes, modelDoc(model), { chat: 'no' })),
  rule('gpt-live-1.2', 'live-webrtc', modelDoc('gpt-live-1.2'), {
    live: 'yes',
    describe: 'conditional',
  }),
  rule('gpt-live-1.2', 'live-websocket', `${docs}guides/live`, { live: 'yes', describe: 'no' }),
  rule('gpt-live-1.1', ['live-webrtc', 'live-websocket'], modelDoc('gpt-live-1.1'), {
    live: 'yes',
    describe: 'no',
  }),
  rule('gpt-live-1', ['live-webrtc', 'live-websocket'], deprecations, { live: 'conditional' }),
  rule('gpt-live-1', ['live-webrtc', 'live-websocket'], modelDoc('gpt-live-1'), { describe: 'no' }),
  rule('gpt-6-luna', 'decisions', `${docs}guides/decisions`, { classify: 'yes', chat: 'no' }),
  rule('gpt-6-luna', 'batch', `${docs}guides/batch`, { batch: 'yes' }),
]
