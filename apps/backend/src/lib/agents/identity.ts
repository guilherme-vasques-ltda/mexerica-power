import { agentConversations } from '@/lib/agent/db'
import { ACCESS_PROJECTION } from '@/lib/agent/db/access'
import { canReplyIn } from '@/lib/agent/devices/conversation-computer'

export type AgentRef = {
  /** Principal whose permissions and credentials this execution may use. */
  userId: string
  sessionId: string
  /**
   * The host runtime this credential was verified against: the conversation's registered
   * runtime at authentication time (MEP-392). Stamped here, in the auth layer, so a caller
   * never has to trust a runtime named by the request or read back by a route.
   */
  runtimeId?: string
  /** Durable runtime provider of the conversation, so hints match the tools the Bot receives. */
  agentRuntime?: string
  /** Durable conversation/run owner when execution is delegated from a shared channel. */
  conversationOwnerUserId?: string
  /**
   * From an exchanged conversation token: the only credentials this request may
   * vend, per selection field. Applied on top of the conversation's selection.
   */
  credentialLimit?: Readonly<Record<string, readonly string[]>>
  /** From an exchanged conversation token: the turn it was minted for. */
  turnKey?: string
  activePackageScope?: { connections: string[]; turnKey?: string }
}

const scopeProjection = {
  'claudeCodePreviewContext.activePackageConnections': 1,
  'claudeCodePreviewContext.activeTurnKey': 1,
} as const

function activePackageScope(conversation: {
  claudeCodePreviewContext?: { activePackageConnections?: string[]; activeTurnKey?: string }
}) {
  const context = conversation.claudeCodePreviewContext

  return context?.activePackageConnections
    ? {
        activePackageScope: {
          connections: context.activePackageConnections,
          turnKey: context.activeTurnKey,
        },
      }
    : {}
}

export function agentSubjectId(ref: AgentRef): string {
  return `${ref.userId}:${ref.sessionId}`
}

/**
 * Verify that the given user owns the given chat session, and return an
 * AgentRef if so. Returns null when the session is unknown or owned by a
 * different user (caller should 404/403).
 */
export async function verifyAgent(userId: string, sessionId: string): Promise<AgentRef | null> {
  if (!sessionId || sessionId.length === 0) return null
  const conv = await agentConversations().findOne(
    { sessionId, userId },
    { projection: { _id: 1, runtimeId: 1, agentRuntime: 1, ...scopeProjection } },
  )

  if (!conv) return null

  return {
    userId,
    sessionId,
    ...activePackageScope(conv),
    ...(conv.runtimeId ? { runtimeId: conv.runtimeId } : {}),
    ...(conv.agentRuntime ? { agentRuntime: conv.agentRuntime } : {}),
  }
}

/**
 * Verify a durable conversation without replacing the execution principal.
 * Shared-channel messages live in one owner's transcript, but every turn must
 * execute as the teammate who actually sent that instruction. A teammate's
 * access is read again on every call, so unsharing the conversation also stops
 * the tokens their earlier turns were given.
 */
export async function verifyAgentForActor(
  actorUserId: string,
  conversationOwnerUserId: string,
  sessionId: string,
): Promise<AgentRef | null> {
  if (actorUserId === conversationOwnerUserId) return verifyAgent(actorUserId, sessionId)
  if (!sessionId) return null
  const conv = await agentConversations().findOne(
    { sessionId, userId: conversationOwnerUserId },
    {
      projection: {
        _id: 0,
        ...ACCESS_PROJECTION,
        runtimeId: 1,
        agentRuntime: 1,
        ...scopeProjection,
      },
    },
  )

  if (!conv || !(await canReplyIn(conv, actorUserId))) return null

  return {
    userId: actorUserId,
    sessionId,
    conversationOwnerUserId,
    ...activePackageScope(conv),
    ...(conv.runtimeId ? { runtimeId: conv.runtimeId } : {}),
    ...(conv.agentRuntime ? { agentRuntime: conv.agentRuntime } : {}),
  }
}
