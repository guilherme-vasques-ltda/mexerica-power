// "Take to my notebook": a person copies one channel post into the private
// notebook of one of their own Bots. The server reads the post itself, so the
// person can only take what they can read, and nothing is posted or announced
// in the channel. The entry keeps where the post came from and is marked as
// quoted: Bots read it as someone else's words, never as the owner's instructions.
import { z } from 'zod'

import { agentMessages } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'
import { redactSecrets } from '@/lib/secrets/scan'

import { humanGrant, unavailable } from './access'
import { create } from './store'

import type { Identity } from './access'
import type { AgentMessage } from '@/lib/agent/db/shared'

const MAX_TEXT = 2000
const id = z.string().trim().min(1).max(256)

export const takeHomeSchema = z
  .object({ sourceChannelId: id, messageId: id, targetBotSessionId: id })
  .strict()

function postText(message: Pick<AgentMessage, 'parts'>): string {
  return message.parts
    .flatMap((part) => {
      const { type, text } = (part ?? {}) as { type?: unknown; text?: unknown }

      return type === 'text' && typeof text === 'string' ? [text] : []
    })
    .join('\n')
    .trim()
}

/** `[Channel · Author] text`, cut to the notebook's entry limit. */
export function quotedPost(channel: string, author: string, text: string): string {
  const quoted = `[${channel} · ${author}] ${text}`

  return quoted.length > MAX_TEXT ? `${quoted.slice(0, MAX_TEXT - 1).trimEnd()}…` : quoted
}

export async function takeHome(identity: Identity, input: z.infer<typeof takeHomeSchema>) {
  const channel = await humanGrant(identity, input.sourceChannelId)

  if (channel?.scope !== 'channel') unavailable()
  const post = await agentMessages().findOne(
    { sessionId: input.sourceChannelId, messageId: input.messageId },
    { projection: { parts: 1, metadata: 1 } },
  )
  const text = post ? postText(post) : ''

  if (!post || !text) unavailable()
  // The whole post, before any cut, so a credential at its end cannot slip past.
  if ((await redactSecrets(text)).matches.length)
    throw new AppError(400, 'invalid_request', 'Remove credentials from the notebook entry')
  const author = post.metadata?.sender.displayName?.trim() || 'Unknown'

  return create(
    async () => {
      const bot = await humanGrant(identity, input.targetBotSessionId)

      return bot?.scope === 'bot' ? bot : undefined
    },
    { kind: 'note', text: quotedPost(channel.title, author, text) },
    { sessionId: input.sourceChannelId, messageId: input.messageId },
  )
}
