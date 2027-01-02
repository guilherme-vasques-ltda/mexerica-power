import type { RuntimeInstance } from '../../types/runtime'

/**
 * Whether a person connected an AI on this computer. The OpenCode a computer comes with reads as
 * signed in on its free models alone, so that one counts only after someone signs it in.
 */
export function hasConnectedAi(agents: RuntimeInstance[]): boolean {
  return agents.some(
    ({ provider, local }) =>
      local?.signedIn === true &&
      (provider !== 'opencode' || local.instanceId !== undefined || local.signedInBy !== undefined),
  )
}
