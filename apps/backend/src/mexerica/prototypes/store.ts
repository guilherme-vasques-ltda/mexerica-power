import { db } from '@/lib/db'

import type { PublishedPage } from '../pages/gateway'
import type { PageReview } from '../pages/review'

export type PrototypeVersion = {
  version: number
  title: string
  /** The page as the Bot wrote it, a file of the Bot's Drive. */
  fileId: string
  sha256: string
  createdAt: Date
}

/** An interactive page a Bot made, one line of versions per artifact id (MEP-2206). */
export type Prototype = {
  _id: string
  teamId: string
  userId: string
  botId: string
  artifactId: string
  title: string
  /** Where its versions are kept, chosen on the first save so a new title never splits them. */
  folder: string
  /** The last version number given out; a save that failed leaves a gap. */
  last: number
  versions: PrototypeVersion[]
  previousFiles?: { botId: string; fileId: string }[]
  /** Which version is on the web, and in which version of the published page (MEP-2209). */
  online?: { pageId: string; pageVersion: number; version: number }
  publicationReview?: PageReview
  deletingPage?: PublishedPage
  erasingAccountSpaces?: string[]
  createdAt: Date
  updatedAt: Date
}

export const prototypes = () => db().collection<Prototype>('mexerica_prototypes')

let indexes: Promise<unknown> | undefined

export function ensurePrototypeIndexes() {
  indexes ??= Promise.all([
    prototypes().createIndex({ teamId: 1, botId: 1, artifactId: 1 }, { unique: true }),
    prototypes().createIndex({ teamId: 1, botId: 1, folder: 1 }, { unique: true }),
    prototypes().createIndex({ userId: 1 }),
    prototypes().createIndex({ teamId: 1, userId: 1, updatedAt: -1, _id: -1 }),
    prototypes().createIndex(
      { 'publicationReview.status': 1, 'publicationReview.id': -1 },
      { partialFilterExpression: { 'publicationReview.status': 'pending' } },
    ),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}
