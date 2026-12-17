// MEP-796: what a send tells the server about an offline computer.
import { holdsComputerWaits } from '../queue/queue-first.ts'

import type { RuntimeInstance } from '../../types/runtime'

/** A runtime on someone's own computer, the only kind a send can wait for. */
export const onLocalRuntime = (runtimeId: string | null | undefined) =>
  Boolean(runtimeId?.startsWith('local_'))

/**
 * The agent a person picked for a new task, kept while only its computer is away: the server
 * can hold that first message for it. Nothing else may stand in silently, or the message would
 * go to an agent they did not pick.
 */
export function pickedOfflineAgent(
  agents: readonly RuntimeInstance[],
  pickedId: string | undefined,
  serverHolds: boolean,
): RuntimeInstance | undefined {
  const picked = agents.find((agent) => agent.id === pickedId)

  return serverHolds &&
    picked?.status === 'active' &&
    !picked.notReady &&
    picked.local?.online === false &&
    picked.local.signedIn !== false &&
    onLocalRuntime(picked.id)
    ? picked
    : undefined
}

// Conversations whose next send its sender asked to try normally, after the offer.
const declined = new Set<string>()

/** The next send in this conversation does not ask; it fails or queues as it would have. */
export function declineComputerWaitOffer(sessionId: string) {
  declined.add(sessionId)
}

/** That send did not go after all: the next one asks again. */
export function forgetDeclinedOffer(sessionId: string) {
  declined.delete(sessionId)
}

/**
 * A send its sender chose to hold carries its intent, the same on every retry. An ordinary send
 * that starts a turn asks instead: if the computer is offline the server offers the wait (409
 * `computer_wait_available`) and stores nothing, rather than failing the turn.
 */
export function computerWaitFields(
  messageId: string,
  target: { runtimeId?: string | null; sessionId?: string },
  send: 'held' | 'turn' | 'side',
  announced = holdsComputerWaits(),
) {
  if (send === 'held') return { computerWait: { intentId: `wait-${messageId}` } }
  if (send !== 'turn' || (target.sessionId && declined.delete(target.sessionId))) return {}

  return announced && onLocalRuntime(target.runtimeId)
    ? { offlineComputerPolicy: 'ask' as const }
    : {}
}
