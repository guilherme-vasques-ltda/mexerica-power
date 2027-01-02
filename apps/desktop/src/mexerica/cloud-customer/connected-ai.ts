import type { RuntimeInstance } from '../../types/runtime'

/**
 * Whether a person connected this AI. The OpenCode a bought computer comes with reads as signed in
 * on its free models alone, so that one counts only after someone signs it in.
 */
export function isConnectedAi({ provider, local }: RuntimeInstance): boolean {
  return (
    local?.signedIn === true &&
    (provider !== 'opencode' || local.instanceId !== undefined || local.signedInBy !== undefined)
  )
}
