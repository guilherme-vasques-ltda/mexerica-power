import { failureOf, runtimeTurnActive } from '../lib/runtimeExecution.ts'

import type { MexeriquinhaFrame } from './mexeriquinhas.ts'
import type { RuntimeExecution } from '../lib/runtimeExecution.ts'

export type MexeriquinhaState = 'erro' | 'precisa-resposta' | 'trabalhando' | 'dormindo' | 'livre'

/** Priority: failed, waiting on the person, working, dormant, free. */
export function mexeriquinhaState(snapshot: RuntimeExecution | undefined): MexeriquinhaState {
  if (!snapshot) return 'livre'
  if (failureOf(snapshot) !== undefined) return 'erro'
  if (snapshot.requestPending || (snapshot.requests?.length ?? 0) > 0) return 'precisa-resposta'
  if (runtimeTurnActive(snapshot)) return 'trabalhando'
  // An active turn whose runtime dropped (`resume_disconnected`) waits like a disconnected one.
  if (
    snapshot.state === 'dormant' ||
    snapshot.state === 'disconnected' ||
    snapshot.state === 'active'
  )
    return 'dormindo'

  return 'livre'
}

type Step = { frame: MexeriquinhaFrame; ms: number }

const FRAMES: Record<MexeriquinhaState, readonly Step[]> = {
  erro: [{ frame: 'erro', ms: 0 }],
  'precisa-resposta': [{ frame: 'precisa-resposta', ms: 0 }],
  trabalhando: [
    { frame: 'trabalhando-1', ms: 450 },
    { frame: 'trabalhando-2', ms: 450 },
  ],
  dormindo: [
    { frame: 'dormindo-1', ms: 1600 },
    { frame: 'dormindo-2', ms: 1600 },
  ],
  livre: [
    { frame: 'livre-1', ms: 4400 },
    { frame: 'piscar', ms: 160 },
  ],
}

/**
 * The frames a state cycles through and how long each one shows, in ms. A state with one frame
 * holds it (its `ms` is 0): nothing ticks.
 */
export function stateFrames(state: MexeriquinhaState): readonly Step[] {
  return FRAMES[state]
}
