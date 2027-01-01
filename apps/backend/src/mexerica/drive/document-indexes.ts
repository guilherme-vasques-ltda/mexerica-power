import { documents } from './storage'

import type { DocumentRow } from './storage'
import type { Filter, UpdateFilter } from 'mongodb'

let indexes: Promise<unknown> | undefined

export async function ensureIndexes() {
  indexes ??= Promise.all([
    documents().createIndex({ teamId: 1, scope: 1, ref: 1 }),
    documents().createIndex({ teamId: 1, ownerId: 1 }),
    documents().createIndex({ teamId: 1, 'grants.id': 1 }),
    documents().createIndex({ teamId: 1, 'published.version': 1 }),
    documents().createIndex({ 'review.token': 1 }, { unique: true, sparse: true }),
    documents().createIndex(
      { teamId: 1, 'comments.external': 1 },
      { partialFilterExpression: { 'comments.external': 'pending' } },
    ),
    documents().createIndex(
      { teamId: 1, 'comments.adjustment.prepared': 1 },
      { partialFilterExpression: { 'comments.adjustment.prepared': false } },
    ),
    dropWordIndex(),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })
  await indexes
}

// The Wiki no longer keeps hashed words of published pages in the database (MEP-427).
async function dropWordIndex() {
  await documents().updateMany(
    { publishedTerms: { $exists: true } } as Filter<DocumentRow>,
    { $unset: { publishedTerms: '' } } as UpdateFilter<DocumentRow>,
  )
  await documents()
    .dropIndex('teamId_1_publishedTerms_1')
    .catch(() => undefined)
}
