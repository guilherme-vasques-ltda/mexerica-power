import { localAgentStatus } from '../../views/onboarding/setup/agentSetup.ts'

import type { LocalRuntimeState } from '../../api/device-types.ts'

/**
 * Without the Engine, IA do Mexerica runs through the OpenCode of this computer. When that one
 * is known to be missing, the card must not read as ready: nothing would answer.
 */
export function managedNeedsOpenCode(
  engineEnabled: boolean,
  state: LocalRuntimeState | null | undefined,
): boolean {
  return !engineEnabled && localAgentStatus(state?.agents.opencode.cli) === 'missing'
}
