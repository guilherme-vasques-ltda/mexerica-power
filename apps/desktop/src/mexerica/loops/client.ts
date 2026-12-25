import { askHome, HomeError } from '../home/client.ts'

import { announcesLoops, parseLoops } from './contract.ts'

import type { LoopsSnapshot } from './contract.ts'

/**
 * Whether this team's server has Loops on. An old one (404) says no; any other failure throws, so the
 * last answer stays.
 */
export async function loopsSupported(teamId: string): Promise<boolean> {
  try {
    return announcesLoops(await askHome(teamId, { kind: 'capabilities' }))
  } catch (error) {
    if (error instanceof HomeError && error.status === 404) return false
    throw error
  }
}

export async function readLoops(teamId: string): Promise<LoopsSnapshot> {
  const parsed = parseLoops(await askHome(teamId, { kind: 'loops' }))

  if (!parsed) throw new HomeError('Unexpected Loops answer', 0)

  return parsed
}

export type LoopAction = 'pauseLoop' | 'resumeLoop' | 'removeLoop'

export async function actOnLoop(teamId: string, kind: LoopAction, loopId: string): Promise<void> {
  await askHome(teamId, { kind, loopId })
}
