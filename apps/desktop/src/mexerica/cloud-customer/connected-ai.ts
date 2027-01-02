import type { RuntimeInstance } from '../../types/runtime'

/**
 * Whether a person connected this AI. OpenCode reads as signed in on its free models alone, so it
 * counts only after someone signs it in.
 */
export function isConnectedAi({ provider, local }: RuntimeInstance): boolean {
  return local?.signedIn === true && (provider !== 'opencode' || local.signedInBy !== undefined)
}
