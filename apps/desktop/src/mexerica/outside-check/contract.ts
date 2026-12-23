// What Desktop and the server agree on for the check of outside text (MEP-1744): the person's own
// choice, off until they turn it on, and their two keys, shared with voice.
import { parseSavedKeys } from '../voice/saved-keys.ts'

import type { SavedKey } from '../voice/saved-keys'

export const CHECK_PROVIDERS = ['google', 'openai'] as const
export type CheckProvider = (typeof CHECK_PROVIDERS)[number]
/** Why the check stopped using a key: the provider refused it, or its credit or limit ran out. */
export type KeyProblem = 'refused' | 'limit'

export type OutsideCheckOffer = { readsPerDay: number }
export type OutsideCheckState = {
  enabled: boolean
  keys: SavedKey<CheckProvider>[]
  problems: Partial<Record<CheckProvider, KeyProblem>>
}

/** Null on a server without the check, or whose offer this app cannot read: nothing is shown. */
export function parseOutsideCheckOffer(value: unknown): OutsideCheckOffer | null {
  const readsPerDay = (value as { outsideCheck?: { readsPerDay?: unknown } } | null)?.outsideCheck
    ?.readsPerDay

  return typeof readsPerDay === 'number' && Number.isInteger(readsPerDay) && readsPerDay > 0
    ? { readsPerDay }
    : null
}

/** The state as the server holds it; an answer this app cannot read fails, never reads as "off". */
export function parseOutsideCheckState(value: unknown): OutsideCheckState {
  const sent = value as { enabled?: unknown; keys?: unknown } | null

  if (typeof sent?.enabled !== 'boolean') throw new Error('Unexpected outside check answer')
  const keys = parseSavedKeys(value, CHECK_PROVIDERS)
  const problems: OutsideCheckState['problems'] = {}

  for (const { provider, status } of keys) {
    const said = (sent.keys as { provider?: unknown; problem?: unknown }[]).find(
      (key) => key.provider === provider,
    )?.problem

    if (status === 'invalid') problems[provider] = 'refused'
    else if (said === 'refused' || said === 'limit') problems[provider] = said
  }

  return { enabled: sent.enabled, keys, problems }
}

export const hasWorkingKey = ({ keys }: OutsideCheckState, provider: CheckProvider) =>
  keys.some((key) => key.provider === provider && key.status === 'ok')
