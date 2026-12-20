// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { rule } from './rule.ts'

const docs = 'https://aistudio.google.com/docs/'
const modelDoc = (model: string) => `${docs}models/${model}`
const content = 'generate-content'
const textModels = [
  ['gemini-helium', 'yes'],
  ['gemini-4-carbon', 'yes'],
  ['gemini-4-neon', 'yes'],
  ['gemini-4-hydrogen', 'yes'],
  ['gemini-4-argon', 'conditional'],
  ['gemini-3.8-flash', 'yes'],
  ['gemini-3.7-flash', 'conditional'],
  ['gemini-3.6-flash', 'yes'],
  ['gemini-3.5-flash', 'conditional'],
  ['gemini-3.5-flash-lite', 'yes'],
  ['gemini-3.1-flash-lite', 'yes'],
  ['gemini-3.1-pro-preview', 'conditional'],
  ['gemini-3-flash-preview', 'conditional'],
] as const
const imageModels = [
  ['gemini-nano-banana-3', 'yes', 'conditional'],
  ['gemini-nano-banana-2.1', 'yes', 'conditional'],
  ['gemini-3.1-flash-image', 'yes', 'conditional'],
  ['gemini-3.1-flash-lite-image', 'yes', 'no'],
  ['gemini-3-pro-image', 'yes', 'no'],
  ['gemini-2.5-flash-image', 'conditional', 'no'],
] as const
const tts = ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts']
const recorded = ['gemini-3.5-transcribe', 'gemini-transcribe-1']
const liveModels = ['gemini-live-1', 'gemini-4-live', 'gemini-3.8-live']
const omni = modelDoc('gemini-omni-flash')

export const google = [
  ...textModels.flatMap(([model, status]) => [
    rule(model, content, modelDoc(model), {
      chat: status,
      describe: status,
      document: status,
      tools: status,
      search: 'conditional',
      generate: 'no',
      speak: 'no',
    }),
    rule(model, 'batch', modelDoc(model), { batch: status }),
  ]),
  ...imageModels.flatMap(([model, status, search]) => [
    rule(model, content, modelDoc(model), { chat: 'no', search, tools: 'no' }),
    rule(model, content, status === 'conditional' ? `${docs}deprecations` : modelDoc(model), {
      generate: status,
      edit: status,
    }),
    rule(model, 'batch', modelDoc(model), { batch: status }),
  ]),
  rule('gemini-omni-1.2-flash', 'interactions', omni, {
    generate: 'yes',
    edit: 'yes',
    extend: 'yes',
    chat: 'no',
  }),
  rule('gemini-omni-1.1-flash', 'interactions', omni, {
    generate: 'conditional',
    edit: 'conditional',
    extend: 'conditional',
    chat: 'no',
  }),
  ...tts.map((model) =>
    rule(model, content, modelDoc(model), { speak: 'yes', chat: 'no', tools: 'no' }),
  ),
  ...recorded.map((model) =>
    rule(model, content, modelDoc(model), { transcribe: 'yes', chat: 'no', tools: 'no' }),
  ),
  rule('gemini-transcribe-live-1', 'live', modelDoc('gemini-transcribe-live-1'), {
    transcribe: 'yes',
    live: 'no',
    chat: 'no',
  }),
  rule('gemini-4-live-translate', 'live', modelDoc('gemini-4-live-translate'), {
    transcribe: 'conditional',
    speak: 'no',
    live: 'no',
    chat: 'no',
  }),
  ...liveModels.map((model) =>
    rule(model, 'live', modelDoc(model), {
      live: 'yes',
      tools: 'yes',
      search: 'conditional',
      speak: 'no',
      chat: 'no',
    }),
  ),
  rule('gemini-live-1', 'live-interactions', modelDoc('gemini-live-1'), {
    live: 'yes',
    tools: 'yes',
    search: 'conditional',
  }),
  rule('gemini-live-duplex-1', 'live-interactions', `${docs}live-api/duplex`, {
    live: 'conditional',
    tools: 'conditional',
    search: 'conditional',
    chat: 'no',
  }),
  rule('gemini-decision-2', ['decisions', content], modelDoc('gemini-decision-2'), { chat: 'no' }),
  rule('gemini-decision-2', 'decisions', modelDoc('gemini-decision-2'), { classify: 'yes' }),
  rule('gemini-embedding-2', ['embeddings', content], modelDoc('gemini-embedding-2'), {
    chat: 'no',
  }),
  rule('gemini-embedding-2', 'embeddings', modelDoc('gemini-embedding-2'), { embed: 'yes' }),
]
