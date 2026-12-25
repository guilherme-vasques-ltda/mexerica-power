import { z } from 'zod'

import { config } from '@/config'

import { PLUGINS_BRAND_NAME } from './brand'
import { composioConnectionCallbackUrl } from './composio-connections'

type Flags = {
  mexericaChatConnect?: boolean
  mexericaComposioCatalog: boolean
  composio: { apiKey?: string }
}

/** Whether the chat may ask to connect a service: the catalog and its sign-in return must work too. */
export function chatConnectAvailable(flags: Flags = config.byos): boolean {
  return (
    flags.mexericaChatConnect === true &&
    flags.mexericaComposioCatalog &&
    Boolean(flags.composio.apiKey?.trim()) &&
    composioConnectionCallbackUrl() !== null
  )
}

const CONNECTS = { composio_managed: 'sign_in', personal_key: 'key' } as const

/** How a service connects, in words that never name the provider. */
export function connectsBy(authState: string): 'sign_in' | 'key' | 'needs_setup' {
  return CONNECTS[authState as keyof typeof CONNECTS] ?? 'needs_setup'
}

export const chatConnectRequest = z
  .strictObject({
    service: z
      .string()
      .min(1)
      .max(100)
      .regex(/^[a-z0-9_-]+$/u)
      .optional()
      .describe(
        `The service's slug from the ${PLUGINS_BRAND_NAME} search, e.g. notion. Omit it when the search found nothing: the card then offers only the person's own MCP server.`,
      ),
  })
  .describe(
    `With category \`preference\`: draw the ${PLUGINS_BRAND_NAME} card, where the person connects a service (or their own MCP server), names it and picks which Bots use it, all inside the chat. ` +
      'Still write `body` and two or three `options` in their language: an app that cannot draw this card asks them as a plain question.',
  )

export type ChatConnectRequest = z.infer<typeof chatConnectRequest>

/** The request_user_decision field, only offered while chat connect is on. */
export function chatConnectSchema(flags: Flags = config.byos) {
  const shape = { mexericaConnect: chatConnectRequest.optional() }

  // Typed as offered either way: a strict schema without it refuses the field when it is off.
  return (chatConnectAvailable(flags) ? shape : {}) as typeof shape
}

const EXCLUSIVE = [
  'providers',
  'credentials',
  'secretName',
  'fields',
  'site',
  'questions',
  'device',
]

/** Why a request cannot draw the card as it asks for it, or null. */
export function chatConnectProblem(
  input: Record<string, unknown>,
  flags: Flags = config.byos,
): string | null {
  if (input.mexericaConnect === undefined) return null
  if (!chatConnectAvailable(flags))
    return `${PLUGINS_BRAND_NAME} cannot be connected from the chat here.`
  if (!chatConnectRequest.safeParse(input.mexericaConnect).success)
    return '`mexericaConnect` takes only `service`, a slug from the search.'
  if (input.category !== 'preference') return '`mexericaConnect` belongs to category `preference`.'
  const extra = EXCLUSIVE.find((field) => input[field] !== undefined)

  if (extra) return `Do not pass \`${extra}\` with \`mexericaConnect\`.`
  if (!Array.isArray(input.options) || input.options.length < 2 || input.options.length > 3)
    return 'Pass two or three `options` with `mexericaConnect`, for apps that ask it as a plain question.'
  if (input.multiSelect) return 'A connect card takes one answer: drop `multiSelect`.'

  return null
}

/** The request's card as its record and its result keep it; nothing without one. */
export function chatConnectOf(input: Record<string, unknown>): {
  mexericaConnect?: ChatConnectRequest
} {
  if (input.mexericaConnect === undefined) return {}
  const parsed = chatConnectRequest.safeParse(input.mexericaConnect)

  return parsed.success ? { mexericaConnect: parsed.data } : {}
}

export const CHAT_CONNECT_INSTRUCTION =
  `The user sees a ${PLUGINS_BRAND_NAME} card below your message: point to it in one short sentence that refers to "the card below" (never "above"). ` +
  `Call the catalog "${PLUGINS_BRAND_NAME}" and never name the company behind it. ` +
  'They connect, name the connection and choose which Bots may use it in the card; you are told in a new message, with its name and id, and continue the original request then. ' +
  'If instead the answer is one of your options as text, their app cannot draw the card: tell them to open the Mexerica app (Desktop, iPhone or Android) to connect there. Never ask for a key, token or password in the chat.'

/** What the bot is told once the card is drawn; nothing for any other question. */
export function chatConnectReply(input: Record<string, unknown>): { instruction?: string } {
  return chatConnectOf(input).mexericaConnect ? { instruction: CHAT_CONNECT_INSTRUCTION } : {}
}

/**
 * The decision tools with `mexericaConnect` added to request_user_decision while chat connect is
 * on. Its strict schema keeps refusing the field otherwise, and keeps its own refinements.
 */
export function withChatConnect<T extends Record<string, unknown>>(
  tools: T,
  flags: Flags = config.byos,
): T {
  const request = tools.request_user_decision as { inputSchema?: unknown } | undefined
  const schema = request?.inputSchema

  if (!chatConnectAvailable(flags) || !(schema instanceof z.ZodObject)) return tools
  const extended = schema.safeExtend(chatConnectSchema(flags))

  return { ...tools, request_user_decision: { ...request, inputSchema: extended } }
}

/** Opening-text lines telling the bot how to connect a service from the chat, or ''. */
export function renderChatConnectPrompt(teamId: string, flags: Flags = config.byos): string {
  if (!chatConnectAvailable(flags)) return ''

  return [
    `## Connecting a service with ${PLUGINS_BRAND_NAME}`,
    '',
    'For a remote MCP, check_mcp_connection by name or exact public endpoint first. Never pass secrets or guess an endpoint. Reuse an existing server. Only the owner selects and approves it via the card. After their answer check again and continue automatically if available; never request a second message or send them to a selection menu. Authorization required is not a selection error. Do not claim login or access based on registration, or retry a failed write.',
    `When the owner privately asks to connect a service or a direct integration would simplify their manual task and no native card fits, offer one optional shortcut without interrupting their request. Check first and skip suggestions already handled, pending or declined. To connect a service (Notion, Linear, …) or their own MCP server, first search ${PLUGINS_BRAND_NAME}: \`bash skills/composio-catalog/scripts/catalog.sh ${teamId} services "NAME"\`. ` +
      'Then call request_user_decision with category `preference` and `mexericaConnect`: `{service}` with the slug found, or `{}` when nothing matched (the card then offers their own MCP server). ' +
      'When a connection of that service is already enabled for you, offer to use it instead of connecting another.',
    `Always call it "${PLUGINS_BRAND_NAME}", never by the provider's name. Never ask for a key, token or password in the chat: the card collects it securely.`,
  ].join('\n')
}
