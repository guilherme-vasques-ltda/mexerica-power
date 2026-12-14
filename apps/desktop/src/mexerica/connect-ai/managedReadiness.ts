import { localAgentStatus } from '../../views/onboarding/setup/agentSetup.ts'

import type { LocalRuntimeState } from '../../api/device-types.ts'

/** The third-party tool and npm package the install button fetches. Passed as values, so the brand rule for the word OpenCode does not rename them. */
export const OPENCODE = 'OpenCode'
export const OPENCODE_PACKAGE = 'opencode-ai'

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
