// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AppError } from '@/lib/errors'

import {
  OPENAB_PROVIDERS,
  isOpenAbProvider,
  runtimeErrorPrefix,
  runtimeLabel,
  runtimeProvider,
} from './runtime-provider'

import type { RuntimeInstance } from './runtime-instances'
import type { OpenAbProvider } from './runtime-provider'
import type { TeamRuntimeEndpoint } from './team-openab-runtime'
import type { AgentConversation } from '@/lib/agent/db'

export type ConversationAgentRuntime = OpenAbProvider

/** Nothing could run the turn: no computer of the user's has this agent signed in. */
export function setupRequired(provider: OpenAbProvider): never {
  throw new AppError(
    409,
    `${runtimeErrorPrefix(provider)}_setup_required`,
    `${runtimeLabel(provider)} is not set up yet. Sign in to it on one of your computers first.`,
  )
}

/**
 * The agent a conversation nothing pins runs on: a ready team agent, else the owner's first
 * online Box agent, else the owner's own signed-in agent on any computer they may use, shared
 * ones included, most recently used first. Only that last step reaches a teammate's shared
 * computer: an agent there is the owner's when they added it, so another member's is never chosen.
 */
export function defaultConversationRuntimeId(
  instances: readonly Pick<RuntimeInstance, 'id' | 'provider' | 'status' | 'kind' | 'local'>[],
  userId: string,
  {
    recentIds = [],
    provider,
    openCodeLast = false,
  }: {
    /** The agents of the owner's latest conversations, most recent first. */
    recentIds?: readonly string[]
    provider?: OpenAbProvider
    /** An OpenCode the owner never used gives way to any other agent on its own computer. */
    openCodeLast?: boolean
  } = {},
): string | undefined {
  const usable = (instance: (typeof instances)[number]) =>
    instance.provider !== 'mexerica-engine' &&
    instance.status === 'active' &&
    (!provider || instance.provider === provider) &&
    (instance.kind !== 'local' ||
      Boolean(
        instance.local?.online && !instance.local.shared && instance.local.signedIn !== false,
      ))

  // A ready team agent runs it: the caller resolves the team's own.
  if (instances.some((instance) => instance.kind !== 'local' && usable(instance))) return undefined
  const boxes = instances.filter((instance) => instance.local?.box && usable(instance))
  // Mexerica: an OpenCode nobody asked for and nobody used only stands in.
  const standIn = ({ id, provider: own }: (typeof instances)[number]) =>
    openCodeLast && !provider && own === 'opencode' && !recentIds.includes(id)
  // It gives way only there: nobody's work moves from the Box, or from one computer, to another.
  const chosen = (among: typeof boxes) => {
    const [picked] = among
    const other =
      picked && standIn(picked)
        ? among.find((row) => !standIn(row) && sameComputer(row, picked))
        : undefined

    return insteadOfOpenCode(picked, among, recentIds) ?? other ?? picked
  }

  if (boxes.length) return chosen(boxes)?.id
  // Nothing else could run it: the owner signing in to an agent is the choice.
  const own = (instance: (typeof instances)[number]) =>
    instance.provider !== 'mexerica-engine' &&
    instance.status === 'active' &&
    (!provider || instance.provider === provider) &&
    Boolean(
      instance.local?.online &&
      instance.local.signedIn !== false &&
      (instance.local.addedBy?.userId ?? instance.local.ownerUserId) === userId,
    )
  const rank = (id: string) => (recentIds.includes(id) ? recentIds.indexOf(id) : Infinity)

  return chosen(instances.filter(own).sort((a, b) => rank(a.id) - rank(b.id)))?.id
}

const sameComputer = (a: Pick<RuntimeInstance, 'local'>, b: Pick<RuntimeInstance, 'local'>) =>
  a.local?.ownerUserId === b.local?.ownerUserId && a.local?.deviceId === b.local?.deviceId

/** Mexerica: the agent that answers through IA do Mexerica, where OpenCode would only be a default:
 *  it stays for whoever used it in their latest conversation. */
function insteadOfOpenCode<T extends Pick<RuntimeInstance, 'id' | 'provider' | 'local'>>(
  picked: T | undefined,
  among: readonly T[],
  recentIds: readonly string[],
): T | undefined {
  if (picked?.provider !== 'opencode' || recentIds[0] === picked.id) return undefined

  return among.find((instance) => instance.local?.mexericaAi && sameComputer(instance, picked))
}

export function validateRequestedAgentRuntime(
  value: unknown,
): asserts value is OpenAbProvider | undefined {
  if (value !== undefined && !isOpenAbProvider(value)) {
    throw new AppError(
      400,
      'invalid_request',
      `agentRuntime must be one of ${OPENAB_PROVIDERS.join(', ')}`,
    )
  }
}

export function validateRequestedRuntimeId(value: unknown): asserts value is string | undefined {
  if (
    value !== undefined &&
    (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/u.test(value))
  ) {
    throw new AppError(400, 'invalid_request', 'runtimeId must identify a runtime instance')
  }
}

/** Existing conversations cannot be reassigned, including to another account of the same provider. */
export function resolveConversationRuntimeId(
  conversation: Pick<AgentConversation, 'agentRuntime' | 'claudeCodePreview' | 'runtimeId'> | null,
  requestedId?: string,
): string | undefined {
  return (
    conversation?.runtimeId ??
    (conversation?.agentRuntime || conversation?.claudeCodePreview ? undefined : requestedId)
  )
}

/** Native transcripts belong to the server, from the first message onward. */
export function isServerAuthoritativeTranscript(
  conversation: Pick<AgentConversation, 'agentRuntime' | 'claudeCodePreview' | 'kind'> | null,
  requestedRuntime?: OpenAbProvider,
): boolean {
  // A channel's messages are each posted to the server by their own sender.
  return Boolean(
    conversation?.kind === 'channel' ||
    isOpenAbProvider(conversation ? conversation.agentRuntime : requestedRuntime) ||
    conversation?.claudeCodePreview,
  )
}

/** A creation preference never overrides an existing conversation's provider. */
export function resolveConversationAgentRuntime(
  conversation: Pick<AgentConversation, 'agentRuntime' | 'claudeCodePreview'> | null,
  teamDefault: ConversationAgentRuntime,
  requestedRuntime?: OpenAbProvider,
): ConversationAgentRuntime {
  if (conversation?.agentRuntime || conversation?.claudeCodePreview)
    return runtimeProvider(conversation.agentRuntime)

  return requestedRuntime ?? runtimeProvider(teamDefault)
}

/** Keep the conversation's runtime and concrete ACP placement authoritative. */
export function selectClaudeCodeChatEndpoint(
  runtime: ConversationAgentRuntime,
  endpoints: TeamRuntimeEndpoint[],
  attachedRuntimeUrl?: string,
  runtimeId?: string,
): TeamRuntimeEndpoint {
  const candidates = runtimeId
    ? endpoints.filter((endpoint) => endpoint.runtimeId === runtimeId)
    : endpoints
  const endpoint = attachedRuntimeUrl
    ? candidates.find((candidate) => candidate.url === attachedRuntimeUrl)
    : candidates[0]

  if (!endpoint) throw runtimeUnavailable(runtime, attachedRuntimeUrl)

  return endpoint
}

export function runtimeUnavailable(
  runtime: ConversationAgentRuntime,
  attachedRuntimeUrl?: string,
): AppError {
  return new AppError(
    503,
    `${runtimeErrorPrefix(runtime)}_runtime_${attachedRuntimeUrl ? 'unavailable' : 'starting'}`,
    attachedRuntimeUrl
      ? `The ${runtimeLabel(runtime)} agent attached to this conversation is unavailable. It will not be moved to another agent; restore the attached agent, then retry.`
      : `${runtimeLabel(runtime)} agent is selected for this conversation, but it is not ready yet. Wait for the agent to come online, then retry.`,
  )
}
