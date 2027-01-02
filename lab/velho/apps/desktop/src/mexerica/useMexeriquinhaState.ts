import { useSyncExternalStore } from 'react'

import { getRuntimeStates, subscribeRuntimeStates } from '../lib/agentRuntimeStates'

import { mexeriquinhaState } from './mexeriquinhaState'

import type { MexeriquinhaState } from './mexeriquinhaState'

function unsubscribeNothing(): void {
  // Nothing was subscribed.
}

const NO_UPDATES = () => unsubscribeNothing

/**
 * The state one agent's face shows. It reads a string, so an update for any other agent leaves
 * this face alone; `follow: false` (a face next to a sent message) does not subscribe at all.
 */
export function useMexeriquinhaState(agentId: string, follow = true): MexeriquinhaState {
  const read = (): MexeriquinhaState =>
    follow ? mexeriquinhaState(getRuntimeStates().get(agentId)) : 'livre'

  return useSyncExternalStore(follow ? subscribeRuntimeStates : NO_UPDATES, read, read)
}
