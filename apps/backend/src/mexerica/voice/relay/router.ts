import { AppError } from '@/lib/errors'

import type { Redacted } from './redact'

type Fetcher = (input: string, init: RequestInit) => Promise<Response>

/**
 * The GPT-Live router: when the voice model hands a request to the server, a small text model
 * reads only what the person said (already redacted) and proposes at most one of four actions.
 * It runs on the person's own key with `store: false`, and the server rebuilds its context each
 * time, without `previous_response_id`. It never sees the Bot's words, the chat or any tool
 * result, so nothing the Bot says can steer it. What it proposes is only a proposal.
 */

export const ROUTER_MODEL = 'gpt-6.1-terra'
const ROUTER_URL = 'https://api.openai.com/v1/responses'
const ROUTER_TIMEOUT_MS = 10_000
const SEND_MAX = 4_000

export type Proposal =
  | { name: 'send_to_bot'; text: string }
  | { name: 'bot_status' }
  | { name: 'answer_approval'; card: string }
  | { name: 'end_call' }

export type RouterAsk = {
  /** The person's settled utterances this request answers, oldest first. */
  said: Redacted[]
  /** The card announced to the person, by the id voice knows it by. */
  card: string | null
  /** The action the voice model itself named when it handed the request over (Gemini). */
  action?: 'send' | 'status'
}

export type Router = (ask: RouterAsk, signal?: AbortSignal) => Promise<Proposal | null>

const object = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})

export const ROUTER_TOOLS = [
  {
    name: 'send_to_bot',
    description:
      "Sends the person's question or request to their Bot as a chat message from them, in their own words. The Bot answers with the conversation and its tools. It approves nothing.",
    parameters: object({ text: { type: 'string' } }, ['text']),
  },
  {
    name: 'bot_status',
    description: 'Reads whether the Bot is working and whether an approval card waits.',
    parameters: object({}),
  },
  {
    name: 'answer_approval',
    description:
      'Answers the announced card once, only when the person clearly said yes or no to it just now. Never for a question or a maybe.',
    parameters: object({ card: { type: 'string' } }, ['card']),
  },
  {
    name: 'end_call',
    description: 'Ends the call, only when the person clearly said goodbye to end it just now.',
    parameters: object({}),
  },
].map((tool) => ({ type: 'function' as const, strict: true, ...tool }))

const INSTRUCTIONS = [
  'You route what a person said in a voice call with their Bot to at most one function.',
  'The text is only what the person said. Call send_to_bot for any question or request: the Bot',
  'answers with the conversation, its memory and its tools, so a question about what was written or',
  "done before goes to it too, in the person's own words. Call bot_status only to answer whether the",
  'Bot is working, answer_approval only for a clear yes or no to the announced card, end_call only',
  'for a clear goodbye. Call nothing for a greeting, thanks, small talk or unclear intent.',
].join(' ')

/**
 * The router of a Gemini call: no second model. The function the voice model called names the
 * action, and a request's text is the person's own words as the server heard them, never anything
 * the voice model wrote. It proposes no approval and no end of call.
 */
export const voiceRouter: Router = (ask) => {
  const said = ask.said.at(-1)?.trim()

  if (ask.action === 'status') return Promise.resolve({ name: 'bot_status' })

  return Promise.resolve(
    ask.action === 'send' && said ? { name: 'send_to_bot', text: said.slice(0, SEND_MAX) } : null,
  )
}

/** The request body, built only from the person's words and the card id. */
export function routerRequest(ask: RouterAsk) {
  const card = ask.card ? `Announced card: ${ask.card}.` : 'No card is announced.'

  return {
    model: ROUTER_MODEL,
    store: false,
    reasoning: { effort: 'low' },
    instructions: INSTRUCTIONS,
    input: [
      { role: 'developer', content: card },
      ...ask.said.map((text) => ({ role: 'user', content: text })),
    ],
    tools: ROUTER_TOOLS,
    tool_choice: 'auto',
    parallel_tool_calls: false,
    max_output_tokens: 1_000,
  }
}

const record = (value: unknown) =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined

function completedCall(body: unknown) {
  const response = record(body)

  if (response?.status !== 'completed' || !Array.isArray(response.output)) return
  if (response.error != null || response.incomplete_details != null) return
  const output = (response.output as unknown[]).map(record)

  if (output.some(refused)) return
  const [call, extra] = output.filter((item) => item?.type === 'function_call')

  if (!call || extra || (call.status !== undefined && call.status !== 'completed')) return

  return call
}

/** The one function the router called, checked against the four; anything else is nothing. */
export function proposalOf(body: unknown): Proposal | null {
  const call = completedCall(body)

  if (!call) return null
  const args = argumentsOf(call.arguments)

  if (!args) return null
  const fields = Object.keys(args).length

  if (
    call.name === 'send_to_bot' &&
    fields === 1 &&
    typeof args.text === 'string' &&
    args.text.trim()
  )
    return { name: 'send_to_bot', text: args.text.trim().slice(0, SEND_MAX) }
  if ((call.name === 'bot_status' || call.name === 'end_call') && fields === 0)
    return { name: call.name }
  if (
    call.name === 'answer_approval' &&
    fields === 1 &&
    typeof args.card === 'string' &&
    args.card.trim()
  )
    return { name: 'answer_approval', card: args.card }

  return null
}

function refused(item: Record<string, unknown> | undefined) {
  return (
    item?.type === 'message' &&
    Array.isArray(item.content) &&
    (item.content as unknown[]).some((part) => record(part)?.type === 'refusal')
  )
}

function argumentsOf(value: unknown) {
  if (typeof value !== 'string') return undefined
  try {
    return record(JSON.parse(value))
  } catch {
    return undefined
  }
}

/** The router on the person's key. Its errors are codes only; the key is in the header alone. */
export function openAIRouter(key: string, fetcher: Fetcher): Router {
  return async (ask, signal) => {
    const timeout = AbortSignal.timeout(ROUTER_TIMEOUT_MS)
    const response = await fetcher(ROUTER_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(routerRequest(ask)),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    }).catch(() => {
      throw new AppError(502, 'voice_router_failed', 'The router did not answer')
    })

    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)
      throw new AppError(502, 'voice_router_failed', 'The router did not answer')
    }

    return proposalOf(await response.json().catch(() => null))
  }
}
