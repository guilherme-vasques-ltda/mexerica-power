import type { AgentProvider } from '../types/runtime.ts'

/**
 * A message that @mentions the viewer, or an invite that brought them in, in a
 * channel or shared agent they have not posted in since.
 */
export type ChannelMention = {
  /** The conversation: a channel, or an agent shared with the viewer. */
  channelId: string
  kind?: 'channel' | 'agent'
  title: string
  /** An invite's is `invite:…`, with no message behind it. */
  messageId: string
  at: string
  /** Someone added the viewer here: announced, never listed. `sender` did it; `text` is empty. */
  invited?: boolean
  sender: { type: 'user' | 'agent' | 'system'; id: string; name: string } | null
  text: string
}

/** A teammate a message @mentions, as the server resolved them. */
export type AgentMessageMention = { id: string; displayName: string }

/** Whether a channel Bot's chip wakes it, or only cites it as context (MEP-792). */
export type BotMentionMode = 'wake' | 'reference'

/**
 * One chip of a channel's Bot in a post, as the composer sends it: UTF-16 offsets into the
 * sent text, `@` included, `end` exclusive. The server names the Bot; an absent mode wakes.
 */
export type ChannelBotMentionInput = {
  id: string
  start: number
  end: number
  mode?: BotMentionMode
}

/** A channel Bot's chip as stored with the post: what the text there reads, and its mode. */
export type ChannelBotMention = ChannelBotMentionInput & {
  displayName: string
  mode: BotMentionMode
}

/** Who a message names with chips: teammates, and in a channel its Bots (MEP-792). */
export type AgentMessageMentions = {
  /** Teammates it @mentions, as the server resolved them. */
  mentions?: AgentMessageMention[]
  /** A person's channel post: each chip of a channel Bot, to wake it or only cite it. */
  botMentions?: ChannelBotMention[]
}

/** The message a message replies to, e.g. a Discord reply; `id` is a channel post's. */
export type AgentMessageReply = { id?: string; authorName: string; text: string }

/** The newest post that woke an agent: who posted it, its first line or file name, and how many came with it. */
export type AgentChannelPost = {
  id: string
  sender: {
    type: 'user' | 'agent' | 'system'
    id: string
    displayName: string
    avatarURL?: string
    agentRuntime?: AgentProvider
  }
  text: string
  more: number
}
