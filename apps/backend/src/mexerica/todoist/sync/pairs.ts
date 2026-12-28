import type { Values } from './fields'
import type { EndedReason, SyncPair } from './types'
import type { TodoistTask } from '../api'

/** Pairs whose task must be looked up, since it is not among the open ones and was not completed. */
export const missingRemotes = (pairs: SyncPair[], tasks: TodoistTask[]): string[] => {
  const open = new Set(tasks.map((task) => task.id))

  return pairs.flatMap((pair) =>
    pair.state === 'linked' && pair.remoteId && !pair.done && !open.has(pair.remoteId)
      ? [pair.remoteId]
      : [],
  )
}

export const without = (
  pair: SyncPair,
  ...keys: ('conflicts' | 'ended' | 'create' | 'refused')[]
) => {
  const next = { ...pair }

  for (const key of keys) delete next[key]

  return next
}

export const end = (pair: SyncPair, ended: EndedReason): SyncPair => ({
  ...without(pair, 'conflicts', 'create', 'refused'),
  state: 'ended',
  ended,
})

/** The only row with this title, if there is exactly one. */
export function only<T extends { values: Values }>(rows: T[], title: string): T | undefined {
  const same = rows.filter((row) => row.values.title === title)

  return same.length === 1 ? same[0] : undefined
}

/** Todoist remembers a command's id for 14 days; after this it could create a second task. */
const CREATE_TRUST_MS = 13 * 86_400_000

export const repeatable = ({ create }: SyncPair, now: number) =>
  create !== undefined && now - create.at.getTime() < CREATE_TRUST_MS
