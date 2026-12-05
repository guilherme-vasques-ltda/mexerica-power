import { z } from 'zod'

import { credentialSource, getConversation } from '@/lib/agent/db'
import { stripPromptControlChars } from '@/lib/agent/prompt-text'
import { AppError } from '@/lib/errors'

import { PLUGINS_BRAND_NAME } from './brand'
import { chatConnectOf } from './chat-connect'
import {
  mcpServerSelectedForBot,
  selectMcpServerForBot,
  unselectMcpServerForBot,
} from './chat-connect-mcp-select'
import { policyGrantsAny } from './connection-policy'

import type { ManagedConnection } from './connection-policy-routes'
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
  /** Adds a team MCP server to the selection of a Bot the person enabled it for. */
  selectMcpServer(args: {
    botId: string
    serverId: string
    userId: string
    teamId: string
  }): Promise<'added' | 'present' | false>
  /** Takes the server back out of a selection this answer added it to, when the answer fails. */
  unselectMcpServer(args: {
    botId: string
    serverId: string
    userId: string
    teamId: string
  }): Promise<void>
  /** Whether a Bot's selection already has this team MCP server. */
  mcpServerSelected(args: {
    botId: string
    serverId: string
    userId: string
    teamId: string
  }): Promise<boolean>
  /** Answers the card with the verified text and wakes the bot that asked; refused once it closed. */
  publish(args: {
    conversation: AgentConversation
    requestId: string
    text: string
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
    `The person connected ${what} in the card.`,
    args.forThisBot
      ? 'It is enabled for you: continue the original request with it.'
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
  const forThisBot = named.includes(thisBot) || (await usesAlready())
  const bots = forThisBot && !named.includes(thisBot) ? [...named, thisBot] : named

  // The selection counts only with the answer: what this call added is taken back if it fails.
  const added: string[] = []

  try {
    if (serverId !== null) {
      for (const botId of named) {
        const selected = await deps.selectMcpServer({ botId, serverId, userId, teamId })

        if (!selected)
          throw new AppError(400, 'chat_connect_bot_not_enabled', 'Enable it for this Bot first', {
            botId,
          })
        if (selected === 'added') added.push(botId)
      }
    }
    await deps.publish({
      conversation,
      requestId: input.requestId,
      text: chatAnswerText({ connection, bots: bots.length, forThisBot }),
      userId,
      teamId,
    })
  } catch (error) {
    await Promise.allSettled(
      added.map((botId) => deps.unselectMcpServer({ botId, serverId: serverId!, userId, teamId })),
    )
    throw error
  }

  return { connection: connection.connection, bots, forThisBot }
}

/** What the route is given; it adds the reads it shares with the permission routes. */
export type ChatAnswerRouteDeps = Omit<ChatAnswerDeps, 'managedConnections' | 'ownBot' | 'store'>

export const defaultChatAnswerDeps: Omit<ChatAnswerRouteDeps, 'publish'> = {
  conversation: (sessionId, userId, teamId) => getConversation(sessionId, userId, teamId),
  botOf: async (conversation) => (await credentialSource(conversation)).sessionId,
  selectMcpServer: selectMcpServerForBot,
  unselectMcpServer: unselectMcpServerForBot,
  mcpServerSelected: mcpServerSelectedForBot,
}
