import { optimisticSenderMetadata } from '../agent/panel/optimisticSender.ts'

import type {
  AgentMessageMention,
  AgentMessageReply,
  AgentPersistedMessage,
} from '../../api/agent-types'
import type { ChannelBotMention } from '../../api/mention-types'
import type { UserInfo } from '../../types'

/**
 * A post as it shows the moment it is sent, under the id the channel will store
 * it by, with its files' uploading card if any.
 */
export function sendingPost(
  id: string,
  text: string,
  user: UserInfo,
  upload?: object,
  mentions?: AgentMessageMention[],
  replyTo?: AgentMessageReply,
  botMentions?: ChannelBotMention[],
): AgentPersistedMessage {
  const sender = optimisticSenderMetadata(user, Date.now())
  const metadata = sender && {
    ...sender,
    ...(mentions?.length ? { mentions } : {}),
    ...(replyTo ? { replyTo } : {}),
    ...(botMentions?.length ? { botMentions } : {}),
  }

  return {
    id,
    role: 'user',
    parts: [...(text.trim() ? [{ type: 'text', text }] : []), ...(upload ? [upload] : [])],
    ...(metadata ? { metadata } : {}),
  }
}

/**
 * What tells a resend of a post from a new one: a failed post sent again as it was keeps its
 * id, so the channel stores it once; changing its words, files, reply, or a chip's mode or
 * place makes it a new post.
 */
export function sendKey(
  text: string,
  paths: readonly string[],
  reply: AgentMessageReply | undefined,
  mentions: readonly AgentMessageMention[] | undefined,
  botMentions: readonly ChannelBotMention[] | undefined,
): string {
  return JSON.stringify([
    reply?.id ?? null,
    text,
    paths,
    mentions?.map((mention) => mention.id) ?? [],
    botMentions?.map((mention) => [mention.id, mention.start, mention.end, mention.mode]) ?? [],
  ])
}

/** The posts still on their way: the channel has not returned them yet. */
export function stillSending(
  stored: readonly AgentPersistedMessage[],
  sending: AgentPersistedMessage[],
): AgentPersistedMessage[] {
  const ids = new Set(stored.map((message) => message.id))
  const left = sending.filter((post) => !ids.has(post.id))

  return left.length === sending.length ? sending : left
}
