import { z } from 'zod'

import { credentialSource, getConversation } from '@/lib/agent/db'
import { stripPromptControlChars } from '@/lib/agent/prompt-text'
import { AppError } from '@/lib/errors'

import { PLUGINS_BRAND_NAME } from './brand'
import { chatConnectOf } from './chat-connect'
import { concludeChatConnect, mcpServerSelectedForBot } from './chat-connect-mcp-select'
import { policyGrantsAny } from './connection-policy'

import type { ManagedConnection } from './connection-policy-routes'
import type { PendingAnswer } from './chat-connect-publisher'
import type { ConnectionPolicyStore } from './connection-policy-store'
import type { AgentConversation } from '@/lib/agent/db'

export const chatAnswerBody = z.strictObject({
  sessionId: z.string().min(1).max(200),
  requestId: z.string().min(1).max(200),
  connection: z
    .string()
    .regex(/^(?:composio:[0-9a-f]{24}|mcp:[0-9a-f]{24}(?::[0-9a-f]{64})?)$/u)
    .describe('The connection the card made, as the bot permissions name it.'),
  botIds: z.array(z.string().min(1).max(200)).max(20),
})

export type ChatAnswer = z.infer<typeof chatAnswerBody>

export type ChatAnswerDeps = {
  conversation(sessionId: string, userId: string, teamId: string): Promise<AgentConversation | null>
  managedConnections(userId: string, teamId: string, role: string): Promise<ManagedConnection[]>
  ownBot(userId: string, teamId: string, botId: string): Promise<boolean>
  store: Pick<ConnectionPolicyStore, 'read'>
  /** The Bot whose permissions this conversation runs with. */
  botOf(conversation: AgentConversation): Promise<string>
  /** Closes the card and writes the MCP selection with it; null when it was no longer open. */
  conclude(args: {
    sessionId: string
    requestId: string
    serverId: string | null
    botIds: string[]
    userId: string
    teamId: string
    /** The answer left for the bot with the conclusion, given the Bots whose selection has it. */
    pending: (selected: string[]) => PendingAnswer
  }): Promise<string[] | null>
  /** Whether a Bot's selection already has this team MCP server. */
  mcpServerSelected(args: {
    botId: string
    serverId: string
    userId: string
    teamId: string
  }): Promise<boolean>
  /**
   * Answers the card: `answer` closes it, with what it grants, and gives the verified text the bot
   * that asked then wakes with; null when the card was no longer open, which is refused.
   */
  publish(args: {
    conversation: AgentConversation
    requestId: string
    answer: (pending: (text: string) => PendingAnswer) => Promise<string | null>
    userId: string
    teamId: string
  }): Promise<void>
}

const field = (value: string) => stripPromptControlChars(value).replace(/\s+/gu, ' ').slice(0, 64)

/** What the asking bot is told: the connection the person made and who may use it, never a secret. */
export function chatAnswerText(args: {
  connection: ManagedConnection
  bots: number
  forThisBot: boolean
}): string {
  const { connection } = args
  const [kind, id] = connection.connection.split(':') as [string, string]
  const what =
    kind === 'mcp'
      ? `their own MCP server "${field(connection.name)}" (server ${id})`
      : `${field(connection.service)} with ${PLUGINS_BRAND_NAME} as "${field(connection.name)}" (connection ${id})`

  return [
    `The person ${kind === 'mcp' ? 'selected' : 'connected'} ${what} in the card.`,
    args.forThisBot
      ? kind === 'mcp'
        ? 'It is enabled for you locally. Verify access with the available MCP tools before claiming success. A 401 requires provider authorization, not a new selection. Never repeat a failed write or ask for another message.'
        : 'It is enabled for you: continue the original request with it.'
      : 'It is not enabled for you: tell them, and do not use it.',
    `Bots verified as enabled: ${String(args.bots)}.`,
  ].join(' ')
}

/**
 * The answer to a Mexerica Plugins card once the person connected, named and enabled it in the
 * app. The server reads every fact it tells the bot: the open card, the connection the person
 * manages and each Bot's saved permission; a Bot named without one is refused, not reported. Only
 * then is the card answered, here, with the text the server wrote: no other route can close it with
 * words.
 */
export async function answerChatConnect(
  input: ChatAnswer & { userId: string; teamId: string; role: string },
  deps: ChatAnswerDeps,
): Promise<{ connection: string; bots: string[]; forThisBot: boolean }> {
  const { userId, teamId } = input
  const conversation = await deps.conversation(input.sessionId, userId, teamId)

  if (!conversation || conversation.userId !== userId || conversation.teamId !== teamId)
    throw new AppError(404, 'not_found', 'Conversation not found')
  const request = conversation.inputRequests?.find((entry) => entry.id === input.requestId)
  const card = request?.status === 'open' ? chatConnectOf(request).mexericaConnect : undefined

  if (!card) throw new AppError(409, 'chat_connect_not_open', 'This connect card is no longer open')
  const connection = (await deps.managedConnections(userId, teamId, input.role)).find(
    (each) => each.connection === input.connection,
  )
  const matches = card.service
    ? connection?.source === 'composio' &&
      connection.service === card.service &&
      connection.active === true
    : connection?.source === 'mcp'

  if (!connection || !matches) throw new AppError(404, 'not_found', 'Connection not found')
  const enabled = async (botId: string) => {
    if (!(await deps.ownBot(userId, teamId, botId))) return false
    const policy = await deps.store.read({ teamId, botId, connection: connection.connection })

    return policy !== null && policyGrantsAny(policy)
  }
  const named = [...new Set(input.botIds)]

  for (const botId of named) {
    if (!(await enabled(botId)))
      throw new AppError(400, 'chat_connect_bot_not_enabled', 'Enable it for this Bot first', {
        botId,
      })
  }
  const thisBot = await deps.botOf(conversation)
  const serverId = connection.source === 'mcp' ? connection.connection.split(':')[1]! : null
  // A Bot left out is only reported, never changed: an MCP server also takes its current selection.
  const usesAlready = async () =>
    (await enabled(thisBot)) &&
    (serverId === null ||
      (await deps.mcpServerSelected({ botId: thisBot, serverId, userId, teamId })))
  let forThisBot = named.includes(thisBot) || (await usesAlready())
  let bots = forThisBot && !named.includes(thisBot) ? [...named, thisBot] : named

  // A Bot gone meanwhile is left out of what the bot is told.
  const told = (done: string[]) => {
    const kept =
      serverId === null ? bots : bots.filter((id) => !named.includes(id) || done.includes(id))

    return {
      kept,
      text: chatAnswerText({ connection, bots: kept.length, forThisBot: kept.includes(thisBot) }),
    }
  }
  // The card closes, the selection is written and the answer is left for the bot in one step: an
  // answer that finds the card closed writes nothing, and a concluded card never opens again.
  const answer = async (pending: (text: string) => PendingAnswer) => {
    const done = await deps.conclude({
      sessionId: conversation.sessionId,
      requestId: input.requestId,
      serverId,
      botIds: named,
      userId,
      teamId,
      pending: (selected) => pending(told(selected).text),
    })

    if (done === null) return null
    const { kept, text } = told(done)

    bots = kept
    forThisBot = kept.includes(thisBot)

    return text
  }

  await deps.publish({ conversation, requestId: input.requestId, answer, userId, teamId })

  return { connection: connection.connection, bots, forThisBot }
}

/** What the route is given; it adds the reads it shares with the permission routes. */
export type ChatAnswerRouteDeps = Omit<ChatAnswerDeps, 'managedConnections' | 'ownBot' | 'store'>

export const defaultChatAnswerDeps: Omit<ChatAnswerRouteDeps, 'publish'> = {
  conversation: (sessionId, userId, teamId) => getConversation(sessionId, userId, teamId),
  botOf: async (conversation) => (await credentialSource(conversation)).sessionId,
  conclude: concludeChatConnect,
  mcpServerSelected: mcpServerSelectedForBot,
}
