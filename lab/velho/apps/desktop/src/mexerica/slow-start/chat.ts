// A Bot chat's side of the slow-start notice (MEP-1796). A post carries no record of what a Bot
// did for it, so the signs are taken from the runtime states as they pass, chat open or not.
import { getRuntimeStates, subscribeRuntimeStates } from '../../lib/agentRuntimeStates.ts'
import { runtimeTurnActive } from '../../lib/runtimeExecution.ts'

import { SILENT_PHASES } from './rule.ts'

import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'

/** The phases only an AI that has already done something reaches. */
const SIGN_PHASES = new Set([
  'thinking',
  'responding',
  'plan',
  'running_tools',
  'retrying',
  'waiting_for_input',
  'provider_wait',
])

/** The Bots whose running turn has shown something. */
const showed = new Set<string>()

export function noteSigns(states: ReadonlyMap<string, RuntimeExecution>): void {
  for (const [sessionId, state] of states) {
    // A turn that ended, or one the AI has not picked up yet, has shown nothing.
    if (!runtimeTurnActive(state) || state.phase === 'starting') showed.delete(sessionId)
    else if (SIGN_PHASES.has(state.phase ?? '')) showed.add(sessionId)
  }
}

subscribeRuntimeStates(() => noteSigns(getRuntimeStates()))

/**
 * Whether no Bot answering a chat has shown anything in its running turn. `answering` holds
 * every Bot whose turn is for this chat; `lastFromPerson` is false once a Bot has posted.
 */
export function silentChat(
  lastFromPerson: boolean,
  answering: readonly (readonly [string, RuntimeExecution])[],
): boolean {
  return (
    lastFromPerson &&
    answering.length > 0 &&
    answering.every(
      ([sessionId, state]) => SILENT_PHASES.has(state.phase ?? '') && !showed.has(sessionId),
    )
  )
}
