// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { rule } from './rule.ts'

const docs = 'https://dev.meta.ai/docs/'
const chatRoutes = ['responses', 'chat-completions', 'messages']
const models = [
  ['muse-wonder-1.0', 'muse-wonder', 'conditional'],
  ['muse-spark-1.3', 'muse-spark', 'yes'],
  ['muse-spark-1.2', 'muse-spark', 'yes'],
  ['muse-spark-1.1', 'muse-spark', 'yes'],
  ['muse-ember-1.1', 'muse-ember', 'yes'],
  ['muse-ember-1.0', 'muse-ember', 'yes'],
] as const
const selfHosted = [
  ['meta-models/Muse-Spark-Open-816B-A42B', 'muse-spark-open'],
  ['meta-models/Muse-Glimmer-1.5-30B', 'muse-glimmer'],
  ['meta-models/Muse-Glimmer-30B', 'muse-glimmer'],
] as const

export const meta = [
  ...models.flatMap(([id, slug, status]) => [
    rule(id, chatRoutes, `${docs}${slug}`, { chat: status, describe: status, tools: status }),
    rule(id, ['responses', 'chat-completions'], `${docs}file-handling`, { document: status }),
    rule(id, 'messages', `${docs}protocols/messages`, { document: status }),
    rule(id, 'chat-completions', `${docs}protocols`, { search: 'no' }),
    rule(id, ['responses', 'messages'], `${docs}protocols`, { search: 'conditional' }),
  ]),
  rule(['muse-image-1.0', 'muse-image-2.0'], [...chatRoutes, 'images'], `${docs}models`, {
    chat: 'no',
  }),
  rule(['muse-image-1.0', 'muse-image-2.0'], 'images', `${docs}models`, {
    generate: 'yes',
    edit: 'yes',
  }),
  rule('muse-image-1.0', 'responses', `${docs}models`, {
    generate: 'yes',
    edit: 'yes',
    search: 'conditional',
  }),
  rule('muse-image-2.0', 'responses', `${docs}models`, { generate: 'no', edit: 'no' }),
  rule('muse-video-2.0', 'videos', `${docs}muse-video`, {
    generate: 'yes',
    edit: 'yes',
    extend: 'yes',
    chat: 'no',
  }),
  rule('muse-video-2.0', chatRoutes, `${docs}models`, { chat: 'no' }),
  rule(
    'muse-voice-transcribe-1.0',
    ['audio-transcriptions', 'live-transcription'],
    `${docs}speech-to-text`,
    {
      transcribe: 'yes',
      chat: 'no',
      live: 'no',
    },
  ),
  rule('muse-voice-transcribe-1.0', chatRoutes, `${docs}models`, { chat: 'no' }),
  rule('muse-realtime-voice-1.0', 'live', `${docs}muse-realtime-voice`, {
    live: 'yes',
    tools: 'conditional',
    search: 'conditional',
    speak: 'no',
    chat: 'no',
  }),
  rule('muse-realtime-voice-1.0', chatRoutes, `${docs}models`, { chat: 'no' }),
  rule('sam-3.1', 'responses', `${docs}sam/overview`, { chat: 'no', generate: 'no', edit: 'no' }),
  ...selfHosted.flatMap(([id, slug]) => [
    rule(id, 'self-hosted', `${docs}${slug}/get-the-model`, {
      chat: 'conditional',
      describe: 'conditional',
    }),
    rule(id, chatRoutes, `${docs}models`, { chat: 'no' }),
  ]),
]
