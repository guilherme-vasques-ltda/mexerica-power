import { z } from 'zod'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

export type ConnectionNameSource = {
  id: string
  storageId?: string
  createdAt: Date
  fallback: string
  identity?: string
  outsideSpace?: boolean
  visible: boolean
  editable: boolean
  /** What an older naming of this connection had, taken once when the API first sees it. */
  initial?: { name?: string; number?: number }
}

type Entry = {
  id: string
  identity?: string
  inactive?: true
  number: number | null
  name: string | null
  revision: number
}
type NameState = { _id: string; revision: number; nextNumber: number; entries: Entry[] }

export type ConnectionNameLoad = () => Promise<
  ConnectionNameSource[] | { rows: ConnectionNameSource[]; teamIds: Set<string> }
>

export const connectionRename = z
  .object({
    id: z.string().min(1).max(256),
    name: z.string().max(512).nullable(),
    revision: z.number().int().nonnegative(),
  })
  .strict()

export type ConnectionRename = z.infer<typeof connectionRename>

const characters = new Intl.Segmenter()

export function normalizeName(name: string) {
  const normalized = name.normalize('NFC').trim().replace(/\s+/gu, ' ')

  if (
    /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(name) ||
    normalized.length === 0 ||
    Array.from(characters.segment(normalized)).length > 64
  ) {
    throw new AppError(400, 'invalid_connection_name', 'Enter a name of 1 to 64 characters')
  }

  return normalized
}

const nameKey = (value: string) => value.toLowerCase().normalize('NFC')

/** Whether a name reads as the service's automatic "Service N" or another connection has it. */
export function nameTaken(name: string, serviceLabel: string, others: { name: string | null }[]) {
  const key = nameKey(name)
  const prefix = `${nameKey(serviceLabel)} `
  const automatic = key.startsWith(prefix) && /^\d+$/u.test(key.slice(prefix.length))

  return automatic || others.some((other) => other.name !== null && nameKey(other.name) === key)
}

function renameEntry(
  entries: Map<string, Entry>,
  target: ConnectionNameSource,
  rename: ConnectionRename,
  serviceLabel: string,
) {
  const entry = entries.get(target.storageId ?? target.id)

  if (!entry) throw new AppError(404, 'connection_not_found', 'Connection not found')
  if (entry.identity !== target.identity) {
    throw new AppError(409, 'connection_identity_changed', 'The connection identity has changed')
  }
  if (entry.revision !== rename.revision) {
    throw new AppError(409, 'connection_name_changed', 'The connection name has changed')
  }
  const name = rename.name === null ? null : normalizeName(rename.name)

  if (entry.name === name) return
  const others = [...entries.values()].filter((other) => other !== entry)

  if (name && nameTaken(name, serviceLabel, others)) {
    throw new AppError(409, 'connection_name_unavailable', 'This name is not available')
  }
  entry.name = name
  entry.revision++
}

function namedView(row: ConnectionNameSource, entry: Entry | undefined, serviceLabel: string) {
  const { id, fallback, editable, identity } = row
  const { name = null, number = null, revision = 0 } = entry ?? {}

  if (identity !== entry?.identity) {
    return { id, displayName: fallback, name: null, number: null, revision, editable: false }
  }

  return {
    id,
    displayName: name ?? (number === null ? fallback : `${serviceLabel} ${String(number)}`),
    name,
    number,
    revision,
    editable,
  }
}

/** Numbers and names already held, and the older numbers that fit (free and not repeated). */
function takenNames(stored: Map<string, Entry>, rows: ConnectionNameSource[]) {
  const numbers = new Set<number>()
  const names = new Set<string>()
  const offered = new Map<number, number>()

  for (const { number, name } of stored.values()) {
    if (number !== null) numbers.add(number)
    if (name !== null) names.add(nameKey(name))
  }
  for (const { storageId, id, initial } of rows) {
    const number = initial?.number

    if (stored.has(storageId ?? id) || number === undefined) continue
    if (Number.isSafeInteger(number) && number > 0)
      offered.set(number, (offered.get(number) ?? 0) + 1)
  }
  const adoptable = new Set(
    [...offered].flatMap(([number, count]) =>
      count === 1 && !numbers.has(number) ? [number] : [],
    ),
  )

  return { names, adoptable }
}

/**
 * Brings over an older name only when it fits this API: a free positive number, or a valid
 * name nobody else has that is not the reserved "<service> <n>" form. Otherwise it starts empty.
 */
function adopt(
  initial: ConnectionNameSource['initial'],
  taken: { adoptable: Set<number>; names: Set<string> },
  serviceLabel: string,
): { name: string | null; number: number | null } {
  const number =
    initial?.number !== undefined && taken.adoptable.has(initial.number) ? initial.number : null
  let name: string | null = null

  if (initial?.name !== undefined) {
    try {
      const normalized = normalizeName(initial.name)
      const key = nameKey(normalized)
      const prefix = `${nameKey(serviceLabel)} `
      const reserved = key.startsWith(prefix) && /^\d+$/u.test(key.slice(prefix.length))

      if (!reserved && !taken.names.has(key)) {
        name = normalized
        taken.names.add(key)
      }
    } catch {
      name = null
    }
  }

  return { name, number }
}

function adoptedEntry(
  initial: ConnectionNameSource['initial'],
  taken: { adoptable: Set<number>; names: Set<string> },
  serviceLabel: string,
) {
  const adopted = adopt(initial, taken, serviceLabel)

  return { ...adopted, revision: adopted.name === null ? 0 : 1 }
}

export async function connectionNames(
  scope: string,
  serviceLabel: string,
  load: ConnectionNameLoad,
  rename?: ConnectionRename,
) {
  const names = db().collection<NameState>('mexerica_connection_names')

  for (let attempt = 0; attempt < 8; attempt++) {
    const previous = await names.findOne({ _id: scope })
    const loaded = await load()
    const rows = Array.isArray(loaded) ? loaded : loaded.rows
    const stored = new Map(previous?.entries.map((entry) => [entry.id, entry]))
    const entries = new Map<string, Entry>()
    let nextNumber = previous?.nextNumber ?? 1
    const ordered = rows
      .filter(({ outsideSpace }) => !outsideSpace)
      .toSorted((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))

    const taken = takenNames(stored, ordered)

    nextNumber = Math.max(nextNumber, ...[...taken.adoptable].map((number) => number + 1))

    for (const { id: publicId, storageId = publicId, identity, initial } of ordered) {
      const known = stored.get(storageId)
      const entry = {
        ...(known ?? {
          id: storageId,
          ...(identity ? { identity } : {}),
          ...adoptedEntry(initial, taken, serviceLabel),
        }),
      }

      // An entry that only ever got an automatic number still takes a name chosen before.
      if (known && known.name === null && known.revision === 0 && initial?.name !== undefined) {
        const { name } = adopt({ name: initial.name }, taken, serviceLabel)

        if (name !== null) Object.assign(entry, { name, revision: 1 })
      }

      if (entry.number === null && (ordered.length > 1 || nextNumber > 1)) {
        entry.number = nextNumber++
      }
      entries.set(storageId, entry)
    }
    const usedNames = new Set(
      [...entries.values()].flatMap(({ inactive, name }) =>
        !inactive && name !== null ? [nameKey(name)] : [],
      ),
    )

    for (const entry of entries.values()) {
      if (!entry.inactive) continue
      delete entry.inactive
      if (entry.name === null) continue
      const key = nameKey(entry.name)

      if (usedNames.has(key)) {
        entry.name = null
        entry.revision++
      } else {
        usedNames.add(key)
      }
    }

    if (rename) {
      const target = ordered.find((row) => row.id === rename.id && row.editable)

      if (!target) throw new AppError(404, 'connection_not_found', 'Connection not found')
      renameEntry(entries, target, rename, serviceLabel)
    }

    const inactive = new Set(
      rows.filter(({ outsideSpace }) => outsideSpace).map(({ id, storageId = id }) => storageId),
    )

    if (!Array.isArray(loaded)) {
      for (const id of stored.keys()) {
        const [source, teamId] = id.split(':', 2)

        if (source === 'team' && teamId && !loaded.teamIds.has(teamId)) inactive.add(id)
      }
    }
    for (const id of inactive) {
      const entry = stored.get(id)

      if (!entry || entries.has(id)) continue
      entries.set(id, { ...entry, inactive: true })
    }
    const saved = [...entries.values()].filter(
      ({ number, revision }) => number !== null || revision > 0,
    )

    if (
      nextNumber !== (previous?.nextNumber ?? 1) ||
      JSON.stringify(saved) !== JSON.stringify(previous?.entries ?? [])
    ) {
      const revision = previous?.revision ?? 0

      try {
        const result = await names.replaceOne(
          { _id: scope, revision },
          { revision: revision + 1, nextNumber, entries: saved },
          { upsert: previous === null },
        )

        if (!result.matchedCount && !result.upsertedCount) continue
      } catch (error) {
        if (typeof error === 'object' && error && 'code' in error && error.code === 11000) continue
        throw error
      }
    }

    return ordered
      .filter(({ visible }) => visible)
      .map((row) => namedView(row, entries.get(row.storageId ?? row.id), serviceLabel))
  }

  throw new AppError(409, 'connection_names_changed', 'Connections changed; try again')
}
