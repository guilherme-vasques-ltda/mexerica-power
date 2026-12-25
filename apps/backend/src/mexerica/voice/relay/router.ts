import { AppError } from '@/lib/errors'

import { bareAnswer } from './consent'
import { PLACE_FUNCTION, placeWords } from './place-automation'

import type { PlaceWords } from './place-automation'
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

/** What the person's words are to the card or question announced to them. */
export type Judged = 'yes' | 'no' | 'other' | 'unclear'

export type Proposal =
  | { name: 'send_to_bot' }
  | { name: 'bot_status' }
  | { name: 'answer_approval'; card: string; answer?: Judged }
  | { name: 'end_call' }
  | ({ name: 'place_automation' } & PlaceWords)

/** What the voice model itself named when it handed a request over (Gemini). */
export type HandOver = 'send' | 'status' | PlaceWords

/** A request of the person's, whole only once the voice hands it over. */
export const isRequest = (
  proposal: Proposal,
): proposal is Extract<Proposal, { name: 'send_to_bot' | 'place_automation' }> =>
  proposal.name === 'send_to_bot' || proposal.name === 'place_automation'

export type RouterAsk = {
  /** The person's settled utterances this request answers, oldest first. */
  said: Redacted[]
  /** The card announced to the person, by the id voice knows it by. */
  card: string | null
  action?: HandOver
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
      'Sends what the person said to their Bot, in their exact words, as a chat message from them. The Bot answers and acts with the conversation and its tools.',
    parameters: object({}),
  },
  {
    name: 'bot_status',
    description: 'Reads whether the Bot is working and whether an approval card waits.',
    parameters: object({}),
  },
  {
    name: 'answer_approval',
    description:
      'Answers the announced card or question. answer: yes or no only when the person clearly said so, with no condition or change; other when they clearly answered with a choice or in their own words; unclear for a maybe, a hesitation, a question about it or anything you doubt.',
    parameters: object(
      {
        card: { type: 'string' },
        answer: { type: 'string', enum: ['yes', 'no', 'other', 'unclear'] },
      },
      ['card', 'answer'],
    ),
  },
  {
    name: 'end_call',
    description: 'Ends the call, only when the person clearly said goodbye to end it just now.',
    parameters: object({}),
  },
].map((tool) => ({ type: 'function' as const, strict: true, ...tool }))

const PLACE_TOOL = {
  type: 'function' as const,
  strict: true,
  ...PLACE_FUNCTION,
  parameters: { ...PLACE_FUNCTION.parameters, additionalProperties: false },
}

const PLACE_INSTRUCTIONS =
  ' Call place_automation, and not send_to_bot, only when they ask for something to be done every time they arrive at or leave a place.'

const INSTRUCTIONS = [
  'You route what a person said in a voice call with their Bot to at most one function.',
  'The text is only what the person said. Call send_to_bot for any question or request: the Bot',
  'answers with the conversation, its memory and its tools, so a question about what was written or',
  'done before, who the Bot is or what it can use goes to it too, and so does any answer to something',
  'the Bot asked, a bare yes or no included when no card is announced. Call bot_status only to answer whether the',
  'Bot is working, answer_approval for whatever they say back to the announced card or question, end_call only',
  'for a clear goodbye. While a card is announced, a new request that has nothing to do with a yes or no, such as',
  '"and also ask the other Bot for a list", is not an answer to it: call send_to_bot for it. A change or a',
  'condition put on a yes, or a question about the card, is still an answer to it: unclear. Call nothing for a greeting, thanks or small talk.',
].join(' ')

/**
 * The router of a Gemini call: no second model. The function the voice model called names the
 * action, and while a card or a question is announced, what the person says answers it: a card
 * takes a plain yes or no, by the fixed phrases alone. It proposes no end of call.
 */
export const voiceRouter: Router = (ask) => {
  const said = ask.said.at(-1)?.trim() ?? ''

  if (ask.card && said && (bareAnswer(said) || ask.action !== 'status'))
    return Promise.resolve({
      name: 'answer_approval',
      card: ask.card,
      answer: ask.card.startsWith('question-') ? 'other' : 'unclear',
    })
  if (ask.action === 'status') return Promise.resolve({ name: 'bot_status' })
  if (typeof ask.action === 'object')
    return Promise.resolve(said ? { name: 'place_automation', ...ask.action } : null)

  return Promise.resolve(ask.action === 'send' && said ? { name: 'send_to_bot' } : null)
}

/** The request body, built only from the person's words and the card id. */
export function routerRequest(ask: RouterAsk, effort: 'none' | 'low' = 'low', places = false) {
  const card = ask.card ? `Announced card: ${ask.card}.` : 'No card is announced.'

  return {
    model: ROUTER_MODEL,
    store: false,
    reasoning: { effort },
    instructions: places ? `${INSTRUCTIONS}${PLACE_INSTRUCTIONS}` : INSTRUCTIONS,
    input: [
      { role: 'developer', content: card },
      ...ask.said.map((text) => ({ role: 'user', content: text })),
    ],
    tools: places ? [...ROUTER_TOOLS, PLACE_TOOL] : ROUTER_TOOLS,
    tool_choice: 'auto',
    parallel_tool_calls: false,
    max_output_tokens: 1_000,
  }
}

const judged = (value: unknown): value is Judged =>
  value === 'yes' || value === 'no' || value === 'other' || value === 'unclear'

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

/** The one function the router called, checked against the ones it had; anything else is nothing. */
export function proposalOf(body: unknown, places = false): Proposal | null {
  const call = completedCall(body)

  if (!call) return null
  const args = argumentsOf(call.arguments)

  if (!args) return null
  const fields = Object.keys(args).length

  if (
    (call.name === 'send_to_bot' || call.name === 'bot_status' || call.name === 'end_call') &&
    fields === 0
  )
    return { name: call.name }
  if (
    call.name === 'answer_approval' &&
    fields === 2 &&
    typeof args.card === 'string' &&
    args.card.trim() &&
    judged(args.answer)
  )
    return { name: 'answer_approval', card: args.card, answer: args.answer }
  const words = places && call.name === PLACE_FUNCTION.name && fields === 3 && placeWords(args)

  return words ? { name: 'place_automation', ...words } : null
}

function refused(item: Record<string, unknown> | undefined) {
  return (
    item?.type === 'message' &&
    Array.isArray(item.content) &&
    (item.content as unknown[]).some((part) => record(part)?.type === 'refusal')
  )
}

function argumentsOf(value: unknown) {
  if (typeof value !== 'string') return
  try {
    return record(JSON.parse(value))
  } catch {
    return
  }
}

/**
 * The router on the person's key. Its errors are codes only; the key is in the header alone. With
 * no card announced it is first asked without reasoning, and a request for the Bot is taken from
 * that at once; anything else, an answer to a card included, is decided with reasoning. So is
 * everything where an automation by place may be asked for: taken for a request, it would run now.
 */
export function openAIRouter(key: string, fetcher: Fetcher, places = false): Router {
  const propose = async (ask: RouterAsk, effort: 'none' | 'low', signal?: AbortSignal) => {
    const timeout = AbortSignal.timeout(ROUTER_TIMEOUT_MS)
    const response = await fetcher(ROUTER_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(routerRequest(ask, effort, places)),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    }).catch(() => {
      throw new AppError(502, 'voice_router_failed', 'The router did not answer')
    })

    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)
      throw new AppError(502, 'voice_router_failed', 'The router did not answer')
    }

    return proposalOf(await response.json().catch(() => null), places)
  }

  return async (ask, signal) => {
    const quick = ask.card || places ? null : await propose(ask, 'none', signal)

    return quick?.name === 'send_to_bot' ? quick : propose(ask, 'low', signal)
  }
}
