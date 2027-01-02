import { BergaError, request } from '../berga/client'

import { ALONE_KINDS } from './types'

import type { AloneChange, AloneSettings } from './types'

function parseSettings(value: unknown): AloneSettings {
  const { off, ask, kinds } = (value ?? {}) as Record<string, unknown>

  if (typeof off !== 'boolean' || !Array.isArray(ask)) throw new Error('Invalid choices')

  return {
    off,
    ask: ALONE_KINDS.filter((kind) => ask.includes(kind)),
    kinds: ALONE_KINDS.filter((kind) =>
      Array.isArray(kinds) ? kinds.includes(kind) : kind !== 'task',
    ),
  }
}

export const readAlone = async (teamId: string) =>
  parseSettings(await request(teamId, { kind: 'alone' }))

export const saveAlone = async (teamId: string, change: AloneChange) =>
  parseSettings(await request(teamId, { kind: 'setAlone', change }))

export type ActionState = 'done' | 'undone' | 'gone'

const status = (error: unknown) => (error instanceof BergaError ? error.status : 0)

/** Whether the action can still be undone; `gone` when the server no longer keeps it. */
export async function readAction(teamId: string, id: string): Promise<ActionState> {
  try {
    const value = (await request(teamId, { kind: 'action', id })) as { state?: unknown } | null

    return value?.state === 'undone' ? 'undone' : 'done'
  } catch (error) {
    if (status(error) === 404) return 'gone'
    throw error
  }
}

/** `changed` when something else changed it since: nothing was touched. */
export async function undoAction(teamId: string, id: string): Promise<ActionState | 'changed'> {
  try {
    await request(teamId, { kind: 'undoAction', id })

    return 'undone'
  } catch (error) {
    if (status(error) === 409) return 'changed'
    if (status(error) === 404) return 'gone'
    throw error
  }
}
