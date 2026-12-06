import { AppError } from '@/lib/errors'

import type { Redacted } from './redact'

type Fetcher = (input: string, init: RequestInit) => Promise<Response>

/**
 * The GPT-Live router: when the voice model hands a request to the server, a small text model
 * reads only what the person said (already redacted) and proposes at most one of five actions.
 * It runs on the person's own key with `store: false`, and the server rebuilds its context each
 * time, without `previous_response_id`. It never sees the Bot's words, the chat or any tool
 * result, so nothing the Bot says can steer it. What it proposes is only a proposal.
 */

export const ROUTER_MODEL = 'gpt-5-mini'
const ROUTER_URL = 'https://api.openai.com/v1/responses'
const ROUTER_TIMEOUT_MS = 10_000
const SEND_MAX = 4_000

export type Proposal =
  | { name: 'send_to_bot'; text: string }
  | { name: 'bot_status' }
  | { name: 'recent_messages'; count: number }
  | { name: 'answer_approval'; card: string }
  | { name: 'end_call' }

export type RouterAsk = {
  /** The person's settled utterances this request answers, oldest first. */
  said: Redacted[]
  /** The card announced to the person, by the id voice knows it by. */
  card: string | null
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
      "Sends the person's request to their Bot as a chat message from them, in their own words. It approves nothing.",
    parameters: object({ text: { type: 'string' } }, ['text']),
  },
  {
    name: 'bot_status',
    description: 'Reads whether the Bot is working and whether an approval card waits.',
    parameters: object({}),
  },
  {
    name: 'recent_messages',
    description: 'Reads the latest messages of the conversation, 1 to 20.',
    parameters: object({ count: { type: 'integer' } }, ['count']),
  },
  {
    name: 'answer_approval',
    description:
      'Allows the announced card once, only when the person clearly said yes to it just now. Never for a question, a no or a maybe.',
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
  'The text is only what the person said. Call send_to_bot for anything the Bot must do or know,',
  'bot_status or recent_messages to answer about the Bot or the chat, answer_approval only for a',
  'clear yes to the announced card, end_call only for a clear goodbye. Otherwise call nothing.',
].join(' ')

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

/** The one function the router called, checked against the five; anything else is nothing. */
export function proposalOf(body: unknown): Proposal | null {
  const calls = (Array.isArray(record(body)?.output) ? (record(body)?.output as unknown[]) : [])
    .map(record)
    .filter((item) => item?.type === 'function_call')

  if (calls.length !== 1) return null
  const call = calls[0] ?? {}
  let args: Record<string, unknown> | undefined

  try {
    args = record(JSON.parse(String(call.arguments)))
  } catch {
    return null
  }
  if (!args) return null
  if (call.name === 'send_to_bot' && typeof args.text === 'string' && args.text.trim())
    return { name: 'send_to_bot', text: args.text.trim().slice(0, SEND_MAX) }
  if (call.name === 'bot_status' || call.name === 'end_call') return { name: call.name }
  if (call.name === 'recent_messages' && Number.isInteger(args.count))
    return { name: 'recent_messages', count: Math.min(20, Math.max(1, args.count as number)) }
  if (call.name === 'answer_approval' && typeof args.card === 'string')
    return { name: 'answer_approval', card: args.card }

  return null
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
