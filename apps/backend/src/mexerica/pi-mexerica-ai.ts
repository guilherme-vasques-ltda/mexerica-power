// IA do Mexerica through Pi: a computer whose Pi can relay it says so, and for whoever has a right
// to it that Pi is ready without a sign-in of its own, offering the routes beside its own models.
import { config } from '@/config'
import { chatRoutes } from '@/config/mexerica-ai-gateway'

import { mexericaAiAllowed } from './ai-gateway-account'

import type { RegisteredAgent } from '@/lib/agent/devices/agent-registry'
import type { LocalRuntimeStatus } from '@/lib/agent/devices/local-runtime/protocol'
import type { LocalAgentSignIn } from '@/lib/claude-code-preview/local-agent-access'
import type { RuntimeModelCatalog } from '@/lib/claude-code-preview/runtime-models'

/** As the relay names the provider in the agent's own config (mexerica-ai.mjs). */
export const MEXERICA_AI_PROVIDER = 'mexerica-ai'

export const offeredRoutes = (hidden: readonly string[] = []) =>
  config.mexericaAiGateway.enabled
    ? chatRoutes(config.mexericaAiGateway.routes)
        .map(({ id }) => id)
        .filter((id) => !hidden.includes(id))
    : []

/** Whether this account may use IA do Mexerica on this server. */
export async function offersMexericaAi(userId: string): Promise<boolean> {
  return (
    offeredRoutes().length > 0 && mexericaAiAllowed(config.mexericaAiGateway.allowedUsers)(userId)
  )
}

/** Whether this computer's own agent of the provider can answer through IA do Mexerica. */
const relaysMexericaAi = (
  status: LocalRuntimeStatus | undefined,
  agent: { provider: string; instanceId?: string },
): boolean => !agent.instanceId && status?.mexericaAiAgents?.includes(agent.provider) === true

type Agent = Pick<RegisteredAgent, 'provider' | 'instanceId' | 'signedIn' | 'neverSignedIn'>

export type MexericaAiSignIn = LocalAgentSignIn & {
  /** The viewer may use IA do Mexerica on it, so it needs no sign-in of its own. */
  mexericaAi?: true
}

/**
 * Which of a computer's agents its viewer is shown, and each one's sign-in as they find it. A
 * server lists its Pi for IA do Mexerica alone: whoever has no right to it, and never signed that
 * Pi in, is shown nothing new.
 */
export async function mexericaAiListing<T extends Agent>(
  running: T[],
  {
    status,
    registered,
    offered,
  }: {
    status: LocalRuntimeStatus | undefined
    registered: (agent: T) => boolean
    offered: () => Promise<boolean>
  },
) {
  // Offline, a Pi never signed in is one its server listed for IA do Mexerica.
  const relays = (agent: Agent) =>
    status
      ? relaysMexericaAi(status, agent)
      : agent.provider === 'pi' && !agent.instanceId && agent.neverSignedIn === true
  const allowed = running.some(relays) && (await offered())

  return {
    shown: running.filter(
      (agent) =>
        allowed ||
        agent.signedIn !== false ||
        !relays(agent) ||
        (registered(agent) && !agent.neverSignedIn),
    ),
    readied: (agent: T, signIn: LocalAgentSignIn): MexericaAiSignIn =>
      allowed && relays(agent) && !signIn.signInEnded
        ? { ...signIn, signedIn: true, mexericaAi: true }
        : signIn,
  }
}

/**
 * Whether a signed-out agent may still take a turn. A Bot's turn is its owner's to pay for,
 * whoever sent it: usually the computer's owner.
 */
export async function answersByMexericaAi(
  status: LocalRuntimeStatus | undefined,
  agent: { provider: string; instanceId?: string },
  payers: readonly string[],
  deps: { offersMexericaAi?: (userId: string) => Promise<boolean> },
): Promise<boolean> {
  if (!relaysMexericaAi(status, agent)) return false
  for (const payer of payers) if (await deps.offersMexericaAi?.(payer)) return true

  return false
}

/** The routes the computer's owner took out of Mexerica AI's list in the embedded engine. */
export const hiddenRoutes = (status: LocalRuntimeStatus | undefined): string[] =>
  status?.mexericaEngine?.profiles.flatMap(({ kind, hiddenModels }) =>
    kind === 'managed' ? (hiddenModels ?? []) : [],
  ) ?? []

/** The agent's own models with the IA do Mexerica routes first. */
export function withMexericaAiModels(
  { models, controls }: RuntimeModelCatalog,
  routes: readonly string[] = offeredRoutes(),
): RuntimeModelCatalog {
  const ours = routes.map((id) => ({ id: `${MEXERICA_AI_PROVIDER}/${id}`, name: id }))

  return {
    models: [...ours, ...models.filter(({ id }) => !id.startsWith(`${MEXERICA_AI_PROVIDER}/`))],
    ...(controls ? { controls } : {}),
  }
}
