// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Made-up chats, turns and posts for the Bot checklist tests: no real data, no stores.
import type { BotChatPlanSource, ChatRef, Reply, ReplyLink, Run } from './source'
import type { AgentMessage } from '@/lib/agent/db/shared'
import type { PlanEntry } from '@/lib/claude-code-preview/plan-update'

export const VIEWER = 'user-ana'
export const TEAM = 'team-1'
export const CHAT = 'chat-1'
export const BOT = 'bot-1'
export const RUN: Run = { streamId: 's1', actorUserId: VIEWER }
export const TURN = 'turn-1'
export const FAKE_KEY = `sk-${'a1B2c3D4e5'.repeat(8)}`
export const at = (second: number) => new Date(Date.UTC(2030, 0, 1, 0, 0, second))

export const chat = (fields: Partial<ChatRef> = {}): ChatRef => ({
  sessionId: CHAT,
  userId: VIEWER,
  teamId: TEAM,
  kind: 'channel',
  agentSessionIds: [BOT],
  ...fields,
})

export const noticeMetadata = (
  fields: { channel?: string; post?: string; sender?: string } = {},
) => ({
  version: 1,
  sender: {
    type: 'system',
    id: fields.sender ?? `channel:${fields.channel ?? CHAT}`,
    displayName: 'Chat',
  },
  source: 'agent.resource',
  resourceUrl: `/teams/${TEAM}/agent/${fields.channel ?? CHAT}`,
  sentAt: at(1).toISOString(),
  channelPost: {
    id: fields.post ?? 'post-1',
    sender: { type: 'user', id: VIEWER, displayName: 'Ana' },
    text: 'Faça o resumo',
    more: 0,
  },
})

export const notice = (fields: Parameters<typeof noticeMetadata>[0] = {}, messageId = 'notice-1') =>
  ({
    messageId,
    sessionId: BOT,
    userId: VIEWER,
    index: 1,
    role: 'user',
    parts: [{ type: 'text', text: 'New messages in a Nuphos channel.' }],
    metadata: noticeMetadata(fields),
    createdAt: at(1),
    updatedAt: at(1),
  }) as unknown as AgentMessage

export const TODOS: PlanEntry[] = [
  { content: 'Ler o contrato', status: 'completed' },
  { content: 'Escrever o resumo', status: 'in_progress' },
]

export const frame = (event: Record<string, unknown>) => `data: ${JSON.stringify(event)}\n\n`
export const planFrame = (todos: unknown[] = TODOS, id = 'acp-plan-0002') =>
  frame({
    type: 'tool-input-available',
    toolCallId: id,
    toolName: 'TodoWrite',
    input: { todos },
  })
export const steer = (metadata: unknown) =>
  frame({ type: 'data-steering', data: { id: 's-1', text: 'Mais um pedido', metadata } })

/** The assistant's persisted answer to a turn: its reported plan and what was steered in. */
export const answer = (parts: unknown[] = [reportedPlan()], fields: Record<string, unknown> = {}) =>
  ({
    messageId: 'answer-1',
    sessionId: BOT,
    userId: VIEWER,
    index: 2,
    role: 'assistant',
    parts,
    createdAt: at(9),
    updatedAt: at(9),
    ...fields,
  }) as unknown as AgentMessage

export const reportedPlan = (todos: unknown[] = TODOS, id = 'acp-plan-0001') => ({
  type: 'tool',
  toolCallId: id,
  toolName: 'TodoWrite',
  state: 'output-available',
  input: { todos },
})

/** A post of the Bot in the chat, as channel_post writes it. */
export const botPost = (messageId = 'bot-post-1', fields: Record<string, unknown> = {}) =>
  ({
    messageId,
    sessionId: CHAT,
    userId: VIEWER,
    index: 5,
    role: 'user',
    parts: [{ type: 'text', text: 'Pronto, resumo feito.' }],
    metadata: {
      version: 1,
      sender: { type: 'agent', id: BOT, displayName: 'Ada' },
      source: 'agent.thread',
      sourceSessionId: BOT,
      sentAt: at(8).toISOString(),
    },
    createdAt: at(8),
    updatedAt: at(8),
    ...fields,
  }) as unknown as AgentMessage

/** Answers each read in turn, so a test can change the world between two proofs. */
const sequence = <T>(items: T[]) => {
  let next = 0

  return () => items[Math.min(next++, items.length - 1)]!
}

export type Options = {
  bot?: boolean
  chats?: (ChatRef | null)[]
  runs?: (Run | null)[]
  channels?: (string[] | null)[]
  frames?: (string[] | null)[]
  postAuthor?: string | null
  /** The Bot's posts in the chat, which stamp and replies read and write like the real store. */
  posts?: AgentMessage[]
}

export function source(tail: AgentMessage[], options: Options = {}) {
  const calls: Record<string, unknown[][]> = {}
  const record = (name: string, args: unknown[]) => {
    calls[name] = [...(calls[name] ?? []), args]
  }
  const chats = sequence(options.chats ?? [chat()])
  const runs = sequence(options.runs ?? [RUN])
  const channels = sequence(options.channels ?? [[CHAT]])
  const frames = sequence(options.frames ?? [[planFrame()]])
  const posts = options.posts ?? []
  const fake: BotChatPlanSource = {
    chat: async (...args) => {
      record('chat', args)

      return chats()
    },
    bot: async (...args) => {
      record('bot', args)

      return options.bot === false || args[0] !== BOT
        ? null
        : { sessionId: BOT, userId: VIEWER, teamId: TEAM }
    },
    tail: async (...args) => {
      record('tail', args)

      return tail
    },
    post: async (...args) => {
      record('post', args)

      return options.postAuthor === null
        ? null
        : ({
            messageId: 'post-1',
            metadata: {
              version: 1,
              sender: { type: 'user', id: options.postAuthor ?? VIEWER, displayName: 'Ana' },
              source: 'nuphos',
              sentAt: at(0).toISOString(),
            },
          } as unknown as AgentMessage)
    },
    run: async (...args) => {
      record('run', args)

      return runs()
    },
    runChannels: async () => channels(),
    frames: async (...args) => {
      record('frames', args)

      return frames()
    },
    replies: async (chatId, userId, botId, openingIds): Promise<Reply[]> => {
      record('replies', [chatId, userId, botId, openingIds])

      return posts
        .filter(
          (post) =>
            post.sessionId === chatId &&
            post.userId === userId &&
            post.botReplyTurn?.botSessionId === botId &&
            post.botReplyTurn.openingIds.join() === openingIds.join(),
        )
        .slice(0, 2)
    },
    stamp: async (chatId, userId, postId, link: ReplyLink) => {
      record('stamp', [chatId, userId, postId, link])
      const post = posts.find(
        (one) => one.sessionId === chatId && one.userId === userId && one.messageId === postId,
      )
      const metadata = post?.metadata as { source?: string; sender?: { id?: string } } | undefined

      if (
        !post ||
        post.botReplyTurn ||
        metadata?.source !== 'agent.thread' ||
        metadata.sender?.id !== link.botSessionId
      )
        return false
      post.botReplyTurn = link

      return true
    },
  }

  return { fake, calls, posts }
}
