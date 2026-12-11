import { storageContext } from '../bot-storage/context'
import { storageFiles } from '../bot-storage/store'
import { deleteForever } from '../bot-storage/trash'
import { documents } from '../drive/storage'

import { sameTeam } from './sign-in-erasure'

import type { StorageFile } from '../bot-storage/types'
import type { Filter } from 'mongodb'

/** Explicit erasure is consent to remove hidden Drive revisions, including staged uploads. */
async function purgeFiles(filter: Filter<StorageFile>) {
  const at = new Date()

  // This also fences attachment of staged revisions. Uploading files remain until their writer
  // settles; deleteForever refuses to remove their row or refund their reservation early.
  await storageFiles().updateMany(
    { ...filter, 'origin.kind': 'document' },
    { $set: { trashedAt: at, purgeAfter: at, updatedAt: at } },
  )
  const ctx = storageContext()

  for await (const file of storageFiles().find({ ...filter, 'origin.kind': 'document' }))
    await deleteForever(ctx, file)
}

export async function eraseTeamDrive(teamId: string) {
  const filter = { teamId: sameTeam(teamId) }

  await documents().updateMany(filter, { $set: { archived: true }, $inc: { sequence: 1 } })
  await purgeFiles(filter)
  await documents().deleteMany(filter)
}

export async function eraseAccountDrive(userId: string) {
  const privateDocs = { ownerId: userId, scope: { $in: ['personal', 'bot'] as const } }

  // Keep the ownership metadata until every byte is gone, so a failed removal is retryable.
  await documents().updateMany(privateDocs, { $set: { archived: true }, $inc: { sequence: 1 } })
  for await (const doc of documents().find(privateDocs)) {
    await purgeFiles({ teamId: doc.teamId, folder: doc._id })
    const removed = await documents().deleteOne({ _id: doc._id, sequence: doc.sequence })

    if (!removed.deletedCount && (await documents().findOne({ _id: doc._id })))
      throw new Error('A Drive document changed during erasure; retry')
  }
  // Fence saves before anonymizing the storage author as well.
  await documents().updateMany(
    {
      $nor: [privateDocs],
      $or: [
        { ownerId: userId },
        { 'head.author': userId },
        { 'history.author': userId },
        { 'published.author': userId },
        { 'grants.id': userId },
        { 'comments.author': userId },
      ],
    },
    [
      {
        $set: {
          sequence: { $add: ['$sequence', 1] },
          ownerId: { $cond: [{ $eq: ['$ownerId', userId] }, '', '$ownerId'] },
          'head.author': { $cond: [{ $eq: ['$head.author', userId] }, '', '$head.author'] },
          history: {
            $map: {
              input: '$history',
              as: 'v',
              in: {
                $cond: [
                  { $eq: ['$$v.author', userId] },
                  { $mergeObjects: ['$$v', { author: '' }] },
                  '$$v',
                ],
              },
            },
          },
          published: {
            $cond: [
              { $eq: ['$published.author', userId] },
              { $mergeObjects: ['$published', { author: '' }] },
              '$published',
            ],
          },
          grants: { $filter: { input: '$grants', cond: { $ne: ['$$this.id', userId] } } },
          comments: { $filter: { input: '$comments', cond: { $ne: ['$$this.author', userId] } } },
        },
      },
    ],
  )
  await storageFiles().updateMany(
    { 'origin.kind': 'document', 'createdBy.userId': userId },
    { $unset: { 'createdBy.userId': '' } },
  )
}
