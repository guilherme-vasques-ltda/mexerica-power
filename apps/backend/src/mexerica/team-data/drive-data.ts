import { documents } from '../drive/storage'

import { sameTeam } from './sign-in-erasure'
import { eraseAccountStorage, eraseTeamStorage } from './storage-data'

import type { TeamDataEntry } from './registry'

export const DRIVE_TEAM_DATA: TeamDataEntry = {
  collection: 'mexerica_drive_documents',
  holds: 'Drive document metadata, revision pointers, publication, grants and comments',
  exported: false,
  why: 'Storage bytes and their private access rules stay out of team ZIPs',
  eraseTeam: async (teamId) => {
    await eraseTeamStorage(teamId)
    await documents().deleteMany({ teamId: sameTeam(teamId) })
  },
  eraseAccount: async (userId) => {
    await eraseAccountStorage(userId)
    await documents().deleteMany({ ownerId: userId, scope: { $in: ['personal', 'bot'] } })
    // Fence in-flight saves before removing references from surviving team documents.
    await documents().updateMany(
      {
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
  },
}
