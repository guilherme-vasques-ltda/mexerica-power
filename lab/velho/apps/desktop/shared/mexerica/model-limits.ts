// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Shared by the main process and the screens, so it imports nothing.
// Model limits an official source states, only for the official OpenAI address through
// Chat Completions (the canonical https://api.openai.com/v1); other routes get none.

export type ModelRoute = { baseUrl: string; protocol: string }

/**
 * `retired`: the provider shut the model down. `tools-elsewhere`: on this route the model
 * answers text but calls tools only through another API. `no-reasoning`: on this route the
 * model works only with reasoning turned off.
 */
export type ModelLimit = 'retired' | 'tools-elsewhere' | 'no-reasoning'

const OFFICIAL_OPENAI = 'https://api.openai.com/v1'

const dated = (name: string) =>
  new RegExp(`^${name.replaceAll('.', '\\.')}(?:-\\d{4}-\\d{2}-\\d{2})?$`, 'u')

const exact = (...names: string[]) =>
  new RegExp(`^(?:${names.join('|').replaceAll('.', '\\.')})$`, 'u')

const OPENAI_RETIRED: readonly { model: RegExp; on: string }[] = [
  { model: exact('gpt-5', 'gpt-5-2025-08-07'), on: '2026-12-11' },
  { model: exact('gpt-5-mini', 'gpt-5-mini-2025-08-07'), on: '2026-12-11' },
]
const OPENAI_TOOLS_ELSEWHERE = [
  'gpt-6.3-astra',
  'gpt-6.2-astra',
  'gpt-6.2-sol',
  'gpt-6.1-sol',
  'gpt-6.1-terra',
].map(dated)
const OPENAI_NO_REASONING = ['gpt-6-sol', 'gpt-6-luna'].map(dated)

/** The official OpenAI address through Chat Completions, the only route these limits cover. */
export const officialOpenAiChat = ({ baseUrl, protocol }: ModelRoute) =>
  protocol === 'openai-chat' && baseUrl === OFFICIAL_OPENAI

export function modelLimit(
  route: ModelRoute,
  model: string,
  now = Date.now(),
): ModelLimit | undefined {
  if (!model || !officialOpenAiChat(route)) return
  if (OPENAI_RETIRED.some((row) => row.model.test(model) && now >= Date.parse(row.on)))
    return 'retired'
  if (OPENAI_TOOLS_ELSEWHERE.some((rule) => rule.test(model))) return 'tools-elsewhere'
  if (OPENAI_NO_REASONING.some((rule) => rule.test(model))) return 'no-reasoning'
}
