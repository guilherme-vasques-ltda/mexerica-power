import { mcpMessageFromHttp, readMcpHttpStream } from '@/lib/mcp/http-response'
import { AppError } from '@/lib/errors'

import { askChatCardOutcome, defaultAccessCardDeps } from '../computer-access/access-card'
import { COMMAND_CARD_WAIT_MS } from '../computer-access/command-approval'
import { readUniqueMcpMessages } from '../connection-policy-mcp'
import { savedLanguage } from '../push-copy'

import copy from './confluence-copy.json'
import { confluenceProviders } from './providers-confluence'

import type { CardOutcome } from '../computer-access/access-card'

const { readTools, writeTools } = confluenceProviders.confluence

type Question = keyof typeof copy
type Who = { userId: string; sessionId: string }
type Card = (who: Who, line: string) => Promise<CardOutcome>

/**
 * What the person confirms every time, Full Access included: who can see the content, and what
 * spends the credits of their Atlassian plan.
 */
const ASKS: ReadonlyMap<string, Question> = new Map([
  ['enableConfluencePublicLink', 'linkOn'],
  ['disableConfluencePublicLink', 'linkOff'],
  ['addConfluenceContentPermissions', 'access'],
  ['removeConfluenceContentPermissions', 'access'],
  ['replaceConfluenceContentPermissions', 'access'],
  ['setConfluenceContentRestrictionState', 'access'],
  ['createConfluenceInfographicForPage', 'credits'],
  ['editConfluenceInfographicForPage', 'credits'],
  ['createConfluenceMauiApp', 'credits'],
  ['editConfluenceMauiApp', 'credits'],
])
/** The person approves exactly what is sent, so what does not fit on a card is not asked. */
const MAX_SHOWN_CHARS = 2000
const MAX_LIST_BYTES = 8 * 1024 * 1024

const scopeOf = (tool: string) => {
  if (tool === 'searchConfluence') return 'search:confluence:agent-interface'

  return `${writeTools.has(tool) ? 'write' : 'read'}:confluence:agent-interface`
}

const mayUse = (tool: string, scopes: readonly string[]) =>
  (readTools.has(tool) || writeTools.has(tool)) && scopes.includes(scopeOf(tool))

const askCard: Card = (who, line) =>
  askChatCardOutcome(
    who,
    {
      toolName: 'mcp__nuphos-tools__confluence_confirm',
      line,
      deviceId: 'confluence',
      access: 'command',
    },
    { ...defaultAccessCardDeps, timeoutMs: COMMAND_CARD_WAIT_MS },
  ).catch(() => 'rejected' as const)

const say = (id: unknown, text: string) =>
  Response.json(
    {
      jsonrpc: '2.0',
      id: id ?? null,
      result: { content: [{ type: 'text', text }], isError: true },
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )

/**
 * What stops a request already classified, or null when it may go: a permission the person has not
 * given Mexerica at Atlassian, or a yes they have not given in the conversation.
 */
export async function confluenceGate(
  who: Who,
  body: Uint8Array,
  scopes: readonly string[],
  card: Card = askCard,
): Promise<Response | null> {
  const parsed = readUniqueMcpMessages(body)
  const calls = (parsed?.messages ?? []).filter(
    (message) => (message as { method?: unknown }).method === 'tools/call',
  ) as { id?: unknown; params: { name: string; arguments?: unknown } }[]

  for (const { id, params } of calls) {
    if (!mayUse(params.name, scopes))
      return say(
        id,
        "Not done: the person's Confluence account was connected without this permission. Tell them, in their language, to open Connectors, disconnect Confluence and connect it again, then allow this Bot on the account.",
      )
    const question = ASKS.get(params.name)

    if (!question) continue
    if (parsed?.batch) return say(id, 'Not done: send this action on its own, not in a batch.')
    const shown = JSON.stringify(params.arguments ?? {})

    if (shown.length > MAX_SHOWN_CHARS)
      return say(
        id,
        'Not done: this request is too long for the person to check on the approval card. Split it into smaller ones.',
      )
    const language = (await savedLanguage(who.userId)) ?? 'en'
    const outcome = await card(who, `${copy[question][language]} · ${shown}`)

    if (outcome === 'approved') continue

    return say(
      id,
      outcome === 'unanswered'
        ? 'Not done: nobody answered the approval in time. Tell the person to ask again when they are here, and do not ask again in this turn.'
        : 'Not done: the person did not approve it in the conversation.',
    )
  }

  return null
}

/** The server lists every product's tools: a Bot sees only those it may use. */
export async function confluenceTools(
  response: Response,
  body: Uint8Array,
  scopes: readonly string[],
  allowed = mayUse,
): Promise<Response> {
  const parsed = readUniqueMcpMessages(body)
  const request = parsed?.messages[0] as { id: string | number; method?: unknown } | undefined

  if (parsed?.batch || request?.method !== 'tools/list' || !response.ok) return response
  const reply = await readMcpHttpStream(response, MAX_LIST_BYTES, {
    expectedId: request.id,
    onTooLarge: () => new AppError(502, 'mcp_upstream_error', 'Remote MCP server request failed.'),
  })
  const message = mcpMessageFromHttp(reply.contentType, reply.text, request.id) as {
    result?: { tools?: { name: string }[] }
  } | null
  const tools = message?.result?.tools
  const headers = new Headers()
  const session = response.headers.get('mcp-session-id')

  if (session) headers.set('mcp-session-id', session)
  if (!Array.isArray(tools)) return Response.json(message, { headers })

  return Response.json(
    {
      ...message,
      result: { ...message?.result, tools: tools.filter(({ name }) => allowed(name, scopes)) },
    },
    { headers },
  )
}
