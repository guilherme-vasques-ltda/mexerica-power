// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { fingerprint, pack, unpack } from './cache'
import { noteSemanticFallback } from './health'
import { beginQuery, encode } from './query'
import { cosine, fuse } from './rank'

import type { HybridVector } from './rank'
import type { MemoryMatch } from '@/lib/agent/memory-slots/types-events'
import type { AnyBulkWriteOperation, Collection, Document, Filter, ObjectId } from 'mongodb'

type Row = {
  _id: ObjectId | string
  updatedAt: Date
  hybridVector?: HybridVector
  revision?: number
  version?: number
  status?: string
  feedback?: string
  profileSlot?: number
}
type Result<T> = T & { score?: number }
type Matched<T> = Result<T> & { matchedBy: MemoryMatch }

type Plan<T extends Row> = {
  collection: Collection<T>
  viewer: string
  query: string
  limit: number
  automatic?: boolean
  scope: (refresh?: boolean) => Promise<Filter<T>>
  lexical: (scope: Filter<T>, hybrid?: boolean) => Promise<Result<T>[]>
  fields: Document
  text: (row: T) => string
  projection?: Document
}

const id = (row: Row) => String(row._id)

function stamp(row: Row) {
  return {
    _id: row._id,
    updatedAt: row.updatedAt,
    ...(row.status ? { status: row.status } : {}),
    revision: row.revision ?? { $exists: false },
    version: row.version ?? { $exists: false },
  }
}

function signal(row: Row) {
  const age = Math.max(0, Date.now() - row.updatedAt.getTime()) / 86400000

  return (
    (row.feedback === 'useful' ? 0.02 : 0) +
    (row.profileSlot != null ? 0.01 : 0) +
    0.01 / (1 + age / 90)
  )
}

type Hit = { row: Row; hash: string; score: number }

async function semantic<T extends Row>(
  plan: Plan<T>,
  scope: Filter<T>,
  query: NonNullable<ReturnType<typeof beginQuery>>,
  deadline: number,
) {
  const { collection, automatic } = plan
  const [needle, rows] = await Promise.all([
    query.vector,
    collection
      .find<T>(scope, {
        projection: {
          ...plan.fields,
          status: 1,
          updatedAt: 1,
          revision: 1,
          version: 1,
          hybridVector: 1,
          feedback: 1,
          profileSlot: 1,
        },
        maxTimeMS: automatic ? 80 : 180,
      })
      .sort({ updatedAt: -1, _id: -1 })
      .limit(automatic ? 128 : 1024)
      .toArray(),
  ])
  const hits: Hit[] = []
  const missing: { row: T; hash: string; text: string }[] = []
  let remaining = automatic ? 450 : 1800

  function consider(row: T, hash: string, vector: number[]) {
    const score = cosine(needle, vector)

    if (score >= (automatic ? 0.6 : 0.5)) hits.push({ row, hash, score: score + signal(row) })
  }

  for (const row of rows) {
    if (!(row.updatedAt instanceof Date)) continue
    const text = plan.text(row).trim().slice(0, 450)

    if (!text) continue
    const hash = fingerprint(text)
    const cached = unpack(hash, row.hybridVector)

    if (cached) consider(row, hash, cached)
    else if (missing.length < (automatic ? 2 : 12) && text.length <= remaining) {
      missing.push({ row, text, hash })
      remaining -= text.length
    }
  }

  if (missing.length && deadline - Date.now() > 35) {
    // Loading the model or the query vector may have overlapped a change
    // of source visibility. Refresh the selection before encoding any text.
    const current = await plan.scope(true)

    if (blocked(current)) return []
    const checked = await collection
      .find<T>(
        {
          $and: [current, { $or: missing.map((item) => stamp(item.row)) }],
        } as Filter<T>,
        { projection: { _id: 1 }, maxTimeMS: 80 },
      )
      .toArray()
    const permitted = new Set(checked.map(id))
    const batch = missing.filter((item) => permitted.has(id(item.row)))

    if (!batch.length || deadline <= Date.now()) return topHits(hits, plan.limit)
    const vectors = await encode(
      query.encoder,
      batch.map((x) => x.text),
      deadline - Date.now(),
    ).catch(() => null)

    // The question and cached rows have valid embeddings even if this
    // incremental indexing batch timed out. Final ACL checks still apply.
    if (!vectors) return topHits(hits, plan.limit)
    const fresh = await plan.scope(true)
    const operations = batch.map(({ row, hash }, i) => {
      const vector = vectors[i]!

      consider(row, hash, vector)

      // No upsert. New revisions and tombstones cannot inherit a late vector.
      return {
        updateOne: {
          filter: { $and: [fresh, stamp(row)] },
          update: { $set: { hybridVector: pack(hash, vector) } },
        },
      }
    })

    await collection.bulkWrite(operations as AnyBulkWriteOperation<T>[], { ordered: false })
  }

  return topHits(hits, plan.limit)
}

function topHits(hits: Hit[], limit: number) {
  hits.sort((a, b) => b.score - a.score)

  return hits.slice(0, Math.min(limit, 5))
}

// The memory availability filters use an empty inclusion list to deny all
// rows. Do not start the encoder for a paused or temporary session either.
function blocked(scope: Document): boolean {
  return (
    [scope._id, scope.teamId].some((field) => Array.isArray(field?.$in) && !field.$in.length) ||
    (Array.isArray(scope.$and) && scope.$and.some(blocked))
  )
}

const textOnly = <T>(rows: Result<T>[]): Matched<T>[] =>
  rows.map((row) => ({ ...row, matchedBy: 'text' }))

/** Compute the semantic branch only from the same authorized pool as the text
 * branch. Re-read under a fresh grant after model latency, including on failure. */
export async function searchHybrid<T extends Row>(plan: Plan<T>): Promise<Matched<T>[]> {
  const scope = await plan.scope()

  if (blocked(scope)) return []
  const timeout = plan.automatic ? 160 : 450
  const query = beginQuery(plan.query, plan.viewer, timeout)

  if (!query) return textOnly(await plan.lexical(scope))
  const [lexical, hits] = await Promise.all([
    plan.lexical(scope, true),
    semantic(plan, scope, query, Date.now() + timeout).catch(() => {
      noteSemanticFallback()

      return null
    }),
  ])

  if (!hits) return textOnly(await plan.lexical(await plan.scope(true)))
  if (!hits.length && !lexical.length) return []
  const byId = new Map(lexical.map((r) => [id(r), r]))
  const matches = new Map(hits.map((hit) => [id(hit.row), hit]))
  const order = fuse([...byId.keys()], [...matches.keys()], plan.limit)
  const refs = order.map((key) => stamp(byId.get(key) ?? matches.get(key)!.row))
  const fresh = await plan.scope(true)
  const docs = await plan.collection
    .find<T>({ $and: [fresh, { $or: refs }] } as Filter<T>, {
      projection: plan.projection ?? { hybridVector: 0 },
      maxTimeMS: 150,
    })
    .toArray()
  const latest = new Map(docs.map((row) => [id(row), row]))

  return order.flatMap((key): Matched<T>[] => {
    const row = latest.get(key)

    if (!row) return []
    const original = byId.get(key)
    const hit = matches.get(key)
    const sameMeaning = hit?.hash === fingerprint(plan.text(row).trim().slice(0, 450))

    if (!original && !sameMeaning) return []
    let matchedBy: MemoryMatch = 'text'

    if (sameMeaning) matchedBy = original ? 'both' : 'meaning'

    return [{ ...row, score: original?.score ?? hit?.score, matchedBy }]
  })
}
