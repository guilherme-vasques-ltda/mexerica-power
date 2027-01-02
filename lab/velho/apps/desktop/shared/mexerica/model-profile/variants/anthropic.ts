// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { rule } from './rule.ts'

const docs = 'https://platform.claude.com/docs/en/'
const deprecations = `${docs}about-claude/model-deprecations`
const pdf = `${docs}build-with-claude/pdf-support`
const toolUse = `${docs}agents-and-tools/tool-use/overview`
const webSearch = `${docs}agents-and-tools/tool-use/web-search-tool`
const batches = `${docs}build-with-claude/batch-processing#supported-models`
const models = [
  ['claude-haiku-5-5', 'haiku-5-5', 'yes'],
  ['claude-sonnet-5-5', 'sonnet-5-5', 'yes'],
  ['claude-opus-5-5', 'opus-5-5', 'yes'],
  ['claude-fable-5-2', 'fable-5-2', 'yes'],
  ['claude-fable-5-1', 'fable-5-1', 'yes'],
  ['claude-fable-5', 'fable-5', 'yes'],
  ['claude-opus-5', 'opus-5', 'yes'],
  ['claude-sonnet-5', 'sonnet-5', 'yes'],
  ['claude-opus-4-8', 'opus-4-8', 'yes'],
  ['claude-opus-4-7', 'opus-4-7', 'yes'],
  ['claude-opus-4-6', 'opus-4-6', 'yes'],
  ['claude-sonnet-4-6', 'sonnet-4-6', 'yes'],
  ['claude-haiku-4-5-20251001', 'haiku-4-5', 'yes'],
  ['claude-haiku-4-5', 'haiku-4-5', 'conditional'],
  ['claude-opus-4-5-20251101', 'opus-4-5', 'conditional'],
  ['claude-opus-4-5', 'opus-4-5', 'conditional'],
  ['claude-mythos-5-2', 'mythos-5-2', 'conditional'],
  ['claude-mythos-5-1', 'mythos-5-1', 'conditional'],
  ['claude-mythos-5', 'mythos-5', 'conditional'],
] as const

export const anthropic = [
  ...models.flatMap(([id, slug, status]) => {
    const source = `${docs}models/${slug}/overview`

    return [
      rule(id, 'messages', source, { chat: status, describe: status, generate: 'no', speak: 'no' }),
      rule(id, 'messages', status === 'yes' ? pdf : source, { document: status }),
      rule(id, 'messages', status === 'yes' ? toolUse : source, { tools: status }),
      rule(id, 'messages', webSearch, { search: 'conditional' }),
      rule(id, 'batch', batches, { batch: status }),
    ]
  }),
  rule('claude-mythos-preview', 'messages', deprecations, { chat: 'conditional' }),
]
