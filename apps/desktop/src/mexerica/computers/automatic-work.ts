import { agentTier, defaultAgent, usable } from '../../lib/agentName.ts'

import type { ThisComputer } from '../../lib/agentName.ts'
import type { RuntimeInstance } from '../../types/runtime.ts'
import type { CloudAvailability } from './cloud-work.ts'

export type WorkDestination = { place: 'cloud' } | { place: 'computer'; runtime: RuntimeInstance }

export function automaticWorkDestination({
  availability,
  cloudCompatible,
  computer,
  userId,
  agents,
  preferredId,
}: {
  /** Undefined means the check is still running or failed. */
  availability: CloudAvailability | undefined
  cloudCompatible: boolean
  computer: ThisComputer
  userId: string
  agents: readonly RuntimeInstance[]
  preferredId?: string
}): WorkDestination | undefined {
  if (!availability) return undefined
  if (availability.available && cloudCompatible) return { place: 'cloud' }
  const own = agents.filter(
    (agent) =>
      agent.kind === 'local' &&
      agent.local?.ownerUserId === userId &&
      agent.local.online === true &&
      agent.local.signedIn === true &&
      !agent.local.agentUnavailable &&
      !agent.local.signInRefused &&
      !agent.local.box &&
      !agent.local.shared &&
      !agent.starting &&
      agentTier(agent, computer) === 'local' &&
      usable(agent),
  )
  const runtime = own.find((agent) => agent.id === preferredId) ?? defaultAgent(own, computer)

  return runtime ? { place: 'computer', runtime } : undefined
}

export const workDestinationKey = (destination: WorkDestination | undefined) =>
  destination?.place === 'computer' ? destination.runtime.id : destination?.place
