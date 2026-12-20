// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { rule } from './rule.ts'

const docs = 'https://docs.grok.com/developers/'
const modelDoc = (model: string) => `${docs}models/${model}.md`
const comparison = `${docs}model-capabilities/text/comparison`
const chatRoutes = ['responses', 'chat-completions']
const chatModels = [
  ['grok-4.7', 'yes'],
  ['grok-4.6', 'yes'],
  ['grok-4.5', 'yes'],
  ['grok-4.3', 'yes'],
  ['grok-4.20-0309-reasoning', 'yes'],
  ['grok-4.20-0309-non-reasoning', 'yes'],
  ['grok-4.20-multi-agent-0309', 'conditional'],
] as const
const retiredChat = [
  'grok-4-1-fast-reasoning',
  'grok-4-1-fast-non-reasoning',
  'grok-4-fast-reasoning',
  'grok-4-fast-non-reasoning',
  'grok-4-0709',
  'grok-3',
]
const voice = `${docs}model-capabilities/audio/speech-to-speech`
const transcription = `${docs}models/speech-to-text.md`
const videos = ['grok-imagine-video', 'grok-imagine-video-1.5', 'grok-imagine-video-1.5-lite']

export const xai = [
  ...chatModels.flatMap(([model, status]) => [
    rule(model, chatRoutes, modelDoc(model), { chat: status, describe: status, tools: status }),
    rule(model, 'responses', comparison, { search: 'conditional' }),
    rule(model, 'chat-completions', comparison, { search: 'no' }),
    rule(model, 'batch', modelDoc(model), { batch: status }),
  ]),
  rule('grok-4.20', chatRoutes, modelDoc('grok-4.20-0309-reasoning'), {
    chat: 'conditional',
    describe: 'conditional',
    tools: 'conditional',
  }),
  rule(retiredChat, chatRoutes, `${docs}migration/may-15-retirement`, { chat: 'conditional' }),
  rule('grok-build-0.1', chatRoutes, `${docs}release-notes`, { chat: 'no' }),
  rule('grok-imagine-image', 'images', modelDoc('grok-imagine-image'), {
    generate: 'yes',
    edit: 'yes',
    chat: 'no',
  }),
  rule('grok-imagine-image-2.0', 'images', modelDoc('grok-imagine-image-2.0'), {
    generate: 'yes',
    edit: 'yes',
    chat: 'no',
  }),
  rule(
    ['grok-imagine-image-quality', 'grok-imagine-image-pro'],
    'images',
    `${docs}migration/imagine-image-quality-nov-2`,
    {
      generate: 'conditional',
      edit: 'conditional',
      chat: 'no',
    },
  ),
  rule(['grok-imagine-image', 'grok-imagine-image-2.0'], chatRoutes, `${docs}models`, {
    chat: 'no',
  }),
  ...videos.map((model) => rule(model, 'videos', modelDoc(model), { generate: 'yes', chat: 'no' })),
  rule(videos, chatRoutes, `${docs}model-capabilities/video/generation`, { chat: 'no' }),
  rule('grok-imagine-video', 'videos', `${docs}model-capabilities/video/editing`, { edit: 'yes' }),
  rule('grok-imagine-video', 'videos', `${docs}model-capabilities/video/extension`, {
    extend: 'yes',
  }),
  rule(videos.slice(1), 'videos', `${docs}model-capabilities/video/editing`, { edit: 'no' }),
  rule(videos.slice(1), 'videos', `${docs}model-capabilities/video/extension`, { extend: 'no' }),
  rule('grok-voice-transcribe-2.0', ['audio-transcriptions', 'live-transcription'], transcription, {
    transcribe: 'yes',
    chat: 'no',
    live: 'no',
  }),
  rule(
    'grok-voice-transcribe-1.0',
    ['audio-transcriptions', 'live-transcription'],
    `${docs}release-notes`,
    {
      transcribe: 'conditional',
      chat: 'no',
    },
  ),
  rule('grok-voice-transcribe-2.0', chatRoutes, transcription, { chat: 'no' }),
  rule(null, 'audio-speech', `${docs}model-capabilities/audio/text-to-speech`, {
    speak: 'yes',
    chat: 'no',
  }),
  rule('grok-voice-3.0', 'live', voice, {
    live: 'yes',
    tools: 'yes',
    search: 'conditional',
    speak: 'no',
    chat: 'no',
  }),
  rule(['grok-voice-latest', 'grok-voice-2.0'], 'live', voice, {
    live: 'conditional',
    speak: 'no',
    chat: 'no',
  }),
]
