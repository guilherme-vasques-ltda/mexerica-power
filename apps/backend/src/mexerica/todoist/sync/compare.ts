import { hash, hashOf, textOf } from './fields'
import { SYNC_FIELDS } from './types'

import type { Values } from './fields'
import type { SyncConflict, SyncField, SyncPair } from './types'

export const conflictToken = (field: SyncField, mexerica: string, todoist: string) =>
  hash(JSON.stringify([field, mexerica, todoist]))

type Fields = {
  pull: SyncField[]
  push: SyncField[]
  conflicts: SyncConflict[]
  base: SyncPair['base']
}

/** Each field on its own: equal, changed on one side, or changed differently on both. */
export function compare(pair: SyncPair, local: Values, remote: Values): Fields {
  const result: Fields = { pull: [], push: [], conflicts: [], base: { ...pair.base } }

  for (const field of SYNC_FIELDS) {
    const here = hashOf(local, field)
    const there = hashOf(remote, field)
    const last = pair.base[field]

    if (here === there) result.base[field] = here
    else if (here === last) result.pull.push(field)
    else if (there === last) result.push.push(field)
    else {
      const mexerica = textOf(local, field)
      const todoist = textOf(remote, field)

      result.conflicts.push({
        field,
        mexerica,
        todoist,
        token: conflictToken(field, mexerica, todoist),
      })
    }
  }

  return result
}

export const pickFields = (onto: Values, from: Values, fields: SyncField[]): Values => ({
  ...onto,
  ...Object.fromEntries(fields.map((field) => [field, from[field]])),
})
