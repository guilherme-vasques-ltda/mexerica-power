// The picture of a window the computer takes when what was asked has no name. It goes to the AI of this
// turn and is kept nowhere: the chat stores a tool's result without its images.
import { generalAccessOf, isBot } from '@/lib/agent/db/access'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { LocalAgentRef } from '@/lib/agent/devices/local-runtime/address'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolResult } from '@/lib/mcp/protocol-rpc'

type Turn = Pick<
  PreviewToolContext,
  'userId' | 'conversationOwnerUserId' | 'turnHuman' | 'turnOrigin' | 'callerTurnOrigin'
>
type Chat = Pick<
  AgentConversation,
  'userId' | 'kind' | 'generalAccess' | 'participantIds' | 'avatar' | 'agentRuntime'
>

/** The agents that always answer through one service. The others may use any, so it is not known. */
const SERVICES = new Map<string | undefined, string>([
  ['claude-code', 'Claude'],
  ['codex', 'Codex'],
  ['grok', 'Grok'],
  ['antigravity', 'Antigravity'],
])

/** Who would see the picture. Null when that is not known, or anyone else may read the conversation. */
export function seerOf(ctx: Turn, chat: Chat): string | null {
  const own =
    chat.userId === ctx.userId &&
    (ctx.conversationOwnerUserId ?? ctx.userId) === ctx.userId &&
    ctx.turnHuman === true &&
    ctx.turnOrigin === 'user' &&
    ctx.callerTurnOrigin === 'user'
  const alone =
    chat.kind !== 'channel' &&
    !chat.participantIds?.length &&
    (isBot(chat) || generalAccessOf({ ...chat, generalAccess: chat.generalAccess }) === 'none')

  return own && alone ? (SERVICES.get(chat.agentRuntime) ?? null) : null
}

/**
 * Whether the agent runs on a computer of this person, where a copy its program keeps stays theirs, and
 * that computer, which need not be the one on screen, tells it answers through the service of its maker. Another provider may be behind the
 * same name, and an older app does not tell.
 */
export async function answersByItsMaker(
  { runtimeId, agentRuntime }: Pick<AgentConversation, 'runtimeId' | 'agentRuntime'>,
  own: (ref: LocalAgentRef) => Promise<boolean>,
  reported: (ref: LocalAgentRef) => Promise<{ makersService?: true } | undefined>,
): Promise<boolean> {
  const ref = runtimeId ? parseLocalRuntimeId(runtimeId) : undefined

  return (
    !!ref &&
    ref.provider === agentRuntime &&
    (await own(ref)) &&
    (await reported(ref))?.makersService === true
  )
}

const ID = /^[a-f0-9-]{36}$/u
const MOST = 1_300_000

export function pictureOf(value: unknown) {
  if (typeof value !== 'object' || value === null) return null
  const { id, data } = value as Record<string, unknown>

  return typeof id === 'string' &&
    ID.test(id) &&
    typeof data === 'string' &&
    data.length <= MOST &&
    /^[A-Za-z0-9+/]+={0,2}$/u.test(data)
    ? { id, data }
    : null
}

/** Without `structuredContent`: an AI given it reads it instead, and the picture would be lost. */
export const withPicture = (result: ToolResult, data: string): ToolResult => ({
  content: [...result.content, { type: 'image', data, mimeType: 'image/jpeg' }],
})
