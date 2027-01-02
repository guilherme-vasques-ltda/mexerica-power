import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'
import { isDuplicateKey } from '@/mexerica/duplicate-key'

import type { BotSection } from './sections'

/** One person's Sessions in one team: folders that group their Bots on the apps' home. */
export type BotSectionsDoc = {
  _id: ObjectId
  teamId: string
  userId: string
  sections: BotSection[]
  revision: number
  createdAt: Date
  updatedAt: Date
}

export const botSections = () => db().collection<BotSectionsDoc>('mexerica_bot_sections')

export type BotSectionsStore = {
  read(teamId: string, userId: string): Promise<BotSectionsDoc | null>
  /** Saves over `expectedRevision`; null when another device saved first. */
  replace(
    teamId: string,
    userId: string,
    expectedRevision: number,
    sections: BotSection[],
    now: Date,
  ): Promise<BotSectionsDoc | null>
}

let indexes: Promise<unknown> | undefined

function ready() {
  indexes ??= botSections()
    .createIndex({ userId: 1, teamId: 1 }, { unique: true, name: 'mexerica_bot_sections_scope' })
    .catch((error: unknown) => {
      indexes = undefined
      throw error
    })

  return indexes
}

export const mongoBotSectionsStore: BotSectionsStore = {
  async read(teamId, userId) {
    return botSections().findOne({ teamId, userId })
  },
  async replace(teamId, userId, expectedRevision, sections, now) {
    await ready()
    if (expectedRevision === 0) {
      const doc: BotSectionsDoc = {
        _id: new ObjectId(),
        teamId,
        userId,
        sections,
        revision: 1,
        createdAt: now,
        updatedAt: now,
      }

      try {
        await botSections().insertOne(doc)

        return doc
      } catch (error) {
        if (isDuplicateKey(error)) return null
        throw error
      }
    }

    return botSections().findOneAndUpdate(
      { teamId, userId, revision: expectedRevision },
      { $set: { sections, updatedAt: now }, $inc: { revision: 1 } },
      { returnDocument: 'after' },
    )
  },
}
