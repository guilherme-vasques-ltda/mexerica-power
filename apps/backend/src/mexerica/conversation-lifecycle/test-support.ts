// In-memory collections for the conversation-lifecycle unit tests.
import type * as dbActual from '@/lib/db'

export type Doc = Record<string, unknown>

export type FakeCollection = {
  docs: Doc[]
  calls: { method: string; filter?: Doc; update?: Doc }[]
  findOne: (filter?: Doc, options?: { projection?: Doc }) => Promise<Doc | null>
  findOneAndUpdate: (filter: Doc, update: Doc, options?: Doc) => Promise<Doc | null>
  updateOne: (filter: Doc, update: Doc) => Promise<{ matchedCount: number }>
  updateMany: (filter: Doc, update: Doc) => Promise<{ matchedCount: number }>
  countDocuments: (filter?: Doc) => Promise<number>
  distinct: (field: string, filter?: Doc) => Promise<unknown[]>
  find: (filter?: Doc) => {
    sort: () => ReturnType<FakeCollection['find']>
    limit: () => ReturnType<FakeCollection['find']>
    toArray: () => Promise<Doc[]>
    batchSize: () => AsyncIterable<Doc>
  }
  failNext?: boolean
}

function getPath(doc: Doc, path: string): unknown {
  let current: unknown = doc

  for (const key of path.split('.')) {
    if (!current || typeof current !== 'object') return
    current = (current as Doc)[key]
  }

  return current
}

function matches(doc: Doc, filter: Doc = {}): boolean {
  return Object.entries(filter).every(([key, value]) => {
    if (key === '$or') return (value as Doc[]).some((one) => matches(doc, one))
    const actual = getPath(doc, key)

    if (value && typeof value === 'object' && !(value instanceof Date)) {
      const op = value as {
        $exists?: boolean
        $gt?: Date
        $lte?: Date
        $in?: unknown[]
        $ne?: unknown
      }

      if (op.$exists !== undefined) return (actual !== undefined) === op.$exists
      if (op.$gt !== undefined) return actual instanceof Date && actual > op.$gt
      if (op.$lte !== undefined) return actual instanceof Date && actual <= op.$lte
      if (op.$in) return op.$in.includes(actual)
      if (op.$ne !== undefined) return actual !== op.$ne
    }

    return Array.isArray(actual) ? actual.includes(value) : actual === value
  })
}

function applyUpdate(doc: Doc, update: Doc) {
  for (const [key, value] of Object.entries((update.$set as Doc | undefined) ?? {})) {
    const parts = key.split('.')
    let target = doc

    for (const part of parts.slice(0, -1)) {
      if (!target[part] || typeof target[part] !== 'object') target[part] = {}
      target = target[part] as Doc
    }
    target[parts.at(-1)!] = value
  }
  for (const key of Object.keys((update.$unset as Doc | undefined) ?? {})) {
    const parts = key.split('.')

    if (parts.length === 1) {
      delete doc[key]
      continue
    }
    let target: Doc | undefined = doc

    for (const part of parts.slice(0, -1)) {
      target = target?.[part] as Doc | undefined
    }
    if (target) delete target[parts.at(-1)!]
  }
}

function project(doc: Doc, projection?: Doc): Doc {
  if (!projection) return { ...doc }
  const out: Doc = {}

  for (const key of Object.keys(projection)) {
    if (key in doc) out[key] = doc[key]
  }

  return out
}

export function fakeCollection(initial: Doc[] = []): FakeCollection {
  const col: FakeCollection = {
    docs: initial,
    calls: [],
    async findOne(filter = {}, options = {}) {
      if (col.failNext) throw new Error('db down')
      col.calls.push({ method: 'findOne', filter })
      const found = col.docs.find((doc) => matches(doc, filter))

      return found ? project(found, options.projection) : null
    },
    async findOneAndUpdate(filter, update, options = {}) {
      if (col.failNext) throw new Error('db down')
      col.calls.push({ method: 'findOneAndUpdate', filter, update })
      const found = col.docs.find((doc) => matches(doc, filter))

      if (!found) return null
      applyUpdate(found, update)

      return project(found, (options as { projection?: Doc }).projection)
    },
    async updateOne(filter, update) {
      if (col.failNext) throw new Error('db down')
      col.calls.push({ method: 'updateOne', filter, update })
      const found = col.docs.find((doc) => matches(doc, filter))

      if (found) applyUpdate(found, update)

      return { matchedCount: found ? 1 : 0 }
    },
    async updateMany(filter, update) {
      if (col.failNext) throw new Error('db down')
      col.calls.push({ method: 'updateMany', filter, update })
      const found = col.docs.filter((doc) => matches(doc, filter))

      for (const doc of found) applyUpdate(doc, update)

      return { matchedCount: found.length }
    },
    async countDocuments(filter = {}) {
      if (col.failNext) throw new Error('db down')
      col.calls.push({ method: 'countDocuments', filter })

      return col.docs.filter((doc) => matches(doc, filter)).length
    },
    async distinct(_field: string) {
      return []
    },
    find(filter = {}) {
      if (col.failNext) throw new Error('db down')
      col.calls.push({ method: 'find', filter })
      const rows = col.docs.filter((doc) => matches(doc, filter)).map((doc) => ({ ...doc }))

      const cursor = {
        sort: () => cursor,
        limit: () => cursor,
        toArray: async () => rows,
        batchSize: () =>
          (async function* () {
            yield* rows
          })(),
      }

      return cursor
    },
  }

  return col
}

export type FakeDb = {
  collections: Record<string, FakeCollection>
  collection: (name: string) => FakeCollection
  db: typeof dbActual.db
}

export function fakeDb(
  collections: Record<string, FakeCollection> = {
    agent_conversations: fakeCollection(),
    mexerica_loops: fakeCollection(),
    agent_triggers: fakeCollection(),
  },
): FakeDb {
  const get = (name: string) => {
    collections[name] ??= fakeCollection()

    return collections[name]!
  }

  return {
    collections,
    collection: get,
    db: (() => ({ collection: get })) as unknown as typeof dbActual.db,
  }
}
