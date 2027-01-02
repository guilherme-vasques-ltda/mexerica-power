import type { RuntimeInstance } from '../../types/runtime'

type Ai = { provider?: string; local?: RuntimeInstance['local'] }

/** OpenCode reads as signed in on its free models alone, until someone signs it in. */
export const freeModelsOnly = ({ provider, local }: Ai): boolean =>
  provider === 'opencode' && local !== undefined && local.signedInBy === undefined

/** Whether a person connected this AI. */
export function isConnectedAi(ai: Ai): boolean {
  return ai.local?.signedIn === true && !freeModelsOnly(ai)
}
