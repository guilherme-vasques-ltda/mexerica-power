import { randomUUID } from 'node:crypto'

import { MongoServerError } from 'mongodb'

import { db } from '@/lib/db'

import type { ManagedSource, ManagedSourceStore } from './model'

export const researchSources = () => db().collection<ManagedSource>('mexerica_research_sources')

export const mongoManagedSources: ManagedSourceStore = {
  get: (owner) => researchSources().findOne(owner),
  async set(owner, revision, settings) {
    if (!settings) {
      if (!revision) return true

      return (await researchSources().deleteOne({ ...owner, revision })).deletedCount === 1
    }
    const next = { ...owner, ...settings, revision: randomUUID() }

    try {
      const result = await researchSources().replaceOne(
        {
          ...owner,
          _id: JSON.stringify([owner.teamId, owner.userId, owner.botId]),
          revision: revision ?? { $exists: false },
        },
        next,
        { upsert: revision === null },
      )

      return result.matchedCount + result.upsertedCount === 1
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000) return false
      throw error
    }
  },
  async claim(owner, revision, before, at) {
    const next = await researchSources().updateOne(
      {
        ...owner,
        revision,
        $or: [{ attemptedAt: { $exists: false } }, { attemptedAt: { $lte: before } }],
      },
      { $set: { attemptedAt: at } },
    )

    return next.modifiedCount === 1
  },
  async settle(owner, revision, attemptedAt, copy) {
    await researchSources().updateOne(
      { ...owner, revision, attemptedAt },
      copy === 'revoked'
        ? { $set: { attemptFailed: true }, $unset: { copy: '' } }
        : { $set: copy ? { copy, attemptFailed: false } : { attemptFailed: true } },
    )
  },
}
