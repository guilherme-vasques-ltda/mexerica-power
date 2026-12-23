// Every index the server creates goes through here (MEP-1859). MongoDB can answer ok to two indexes
// created at once on a collection that does not exist yet and leave one out: a missing unique index
// is a lock or a no-repeat rule that silently is not there.
import { AsyncLocalStorage } from 'node:async_hooks'
import { Collection, MongoServerError } from 'mongodb'

import { logEvent } from '@/lib/observability'

import type { CreateIndexesOptions, IndexDescription, IndexSpecification } from 'mongodb'

type Missing = 'not_confirmed' | 'repeated_data' | 'not_created'

const DUPLICATE_KEY = 11000
const starting = new AsyncLocalStorage<true>()
const last = new Map<string, Promise<unknown>>()
const wanted = new Map<string, { collection: string; key: string; missing?: Missing }>()

/* eslint-disable-next-line @typescript-eslint/unbound-method -- each is called with its collection */
const { createIndex, createIndexes } = Collection.prototype

/** One creation at a time on each collection, in the order they were asked for. */
async function inTurn<T>(namespace: string, create: () => Promise<T>): Promise<T> {
  const turn = (last.get(namespace) ?? Promise.resolve()).then(create)
  const settled = turn.catch(() => undefined)

  last.set(namespace, settled)
  try {
    return await turn
  } finally {
    if (last.get(namespace) === settled) last.delete(namespace)
  }
}

const describeKey = (key: IndexSpecification) => JSON.stringify(key)

function want(collection: Collection, key: IndexSpecification) {
  const id = `${collection.namespace} ${describeKey(key)}`
  const entry = wanted.get(id) ?? {
    collection: collection.collectionName,
    key: describeKey(key),
    missing: 'not_confirmed' as Missing,
  }

  wanted.set(id, entry)

  return entry
}

async function isThere(collection: Collection, name: string): Promise<boolean> {
  try {
    return (await collection.listIndexes().toArray()).some(
      (index) => (index as { name?: string; unique?: boolean }).name === name && index.unique,
    )
  } catch (error) {
    // Only a collection that does not exist answers this: its index was left out.
    if (error instanceof MongoServerError && error.codeName === 'NamespaceNotFound') return false
    throw error
  }
}

/** Creates one unique index and reads it back; created again once when it is not there. */
async function createUnique(
  collection: Collection,
  key: IndexSpecification,
  create: () => Promise<string>,
): Promise<string> {
  const entry = want(collection, key)

  try {
    let name = await create()

    if (!(await isThere(collection, name))) {
      name = await create()
      if (!(await isThere(collection, name))) {
        entry.missing = 'not_created'
        warn(entry)

        return name
      }
    }
    delete entry.missing

    return name
  } catch (error) {
    if (!(error instanceof MongoServerError) || error.code !== DUPLICATE_KEY) throw error
    entry.missing = 'repeated_data'
    warn(entry)
    // Repeated rows never stop the server from starting, nor are they touched.
    if (starting.getStore()) return ''
    throw error
  }
}

/** Names the index, never the repeated value: it can be a person's email. */
function warn({
  collection,
  key,
  missing,
}: {
  collection: string
  key: string
  missing?: Missing
}) {
  logEvent('warn', 'backend.mongodb.unique_index_missing', { collection, key, reason: missing })
}

/** Puts every `createIndex` and `createIndexes` of the server in line, unique ones checked. */
export function installIndexCreation(): void {
  Collection.prototype.createIndex = function (
    this: Collection,
    key: IndexSpecification,
    options?: CreateIndexesOptions,
    ...rest: unknown[]
  ) {
    const create = () =>
      createIndex.apply(this, [key, options, ...rest] as unknown as Parameters<typeof createIndex>)

    return inTurn(this.namespace, () =>
      options?.unique ? createUnique(this, key, create) : create(),
    )
  } as typeof createIndex

  Collection.prototype.createIndexes = function (
    this: Collection,
    indexes: IndexDescription[],
    ...rest: unknown[]
  ) {
    const create = (some: IndexDescription[]) =>
      createIndexes.apply(this, [some, ...rest] as unknown as Parameters<typeof createIndexes>)

    return inTurn(this.namespace, async () => {
      const plain = indexes.filter((index) => !index.unique)
      const names = plain.length ? await create(plain) : []

      for (const index of indexes.filter((each) => each.unique))
        names.push(
          await createUnique(
            this,
            index.key as IndexSpecification,
            async () => (await create([index]))[0]!,
          ),
        )

      return names
    })
  } as typeof createIndexes
}

/** Runs the server's own index setup: repeated data leaves a warning instead of stopping it. */
export const whileStarting = <T>(setup: () => Promise<T>): Promise<T> => starting.run(true, setup)

/** The unique indexes asked for so far and why each one that is missing is. */
export const uniqueIndexes = () => [...wanted.values()].map((entry) => ({ ...entry }))

/** Says at startup how many unique indexes the server counts on and which are not there. */
export function reportUniqueIndexes(): void {
  const all = uniqueIndexes()
  const missing = all.filter((entry) => entry.missing)

  logEvent(missing.length ? 'warn' : 'info', 'backend.mongodb.unique_indexes_checked', {
    expected: all.length,
    missing: missing.map(({ collection, key, missing: reason }) => ({ collection, key, reason })),
  })
}
