// What a project's Wiki keeps (MEP-2771), for the team and account erasure registry.
import { db } from '@/lib/db'

import { eraseOwnProjectRows } from './project-deliverables-data'
import { sameTeam } from './sign-in-erasure'

import type { TeamDataEntry } from './registry'

const wikis = () => db().collection('mexerica_project_wikis')
const versions = () => db().collection('mexerica_project_wiki_versions')

const stripBlocks = (userId: string) => ({
  $map: {
    input: { $ifNull: ['$blocks', []] },
    as: 'block',
    in: {
      $cond: [
        { $eq: ['$$block.by', userId] },
        { $mergeObjects: ['$$block', { by: '' }] },
        '$$block',
      ],
    },
  },
})

export const PROJECT_WIKI_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_project_wikis',
    holds:
      "Each project's Wiki page: blocks, their sources and authors, automatic update settings and last state",
    exported: false,
    why: 'Projects need their own ZIP part first; a team imported elsewhere makes them again',
    eraseTeam: (teamId) => wikis().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: async (userId) => {
      await eraseOwnProjectRows(wikis(), userId, '_id')
      await wikis().updateMany({ 'blocks.by': userId }, [{ $set: { blocks: stripBlocks(userId) } }])
      await wikis().updateMany({ 'auto.userId': userId }, [
        {
          $set: {
            auto: { $mergeObjects: [{ $ifNull: ['$auto', {}] }, { on: false, userId: '' }] },
            state: 'idle',
          },
        },
        { $unset: ['auto.runtimeId', 'auto.model', 'pending', 'lease', 'error'] },
      ])
    },
  },
  {
    collection: 'mexerica_project_wiki_versions',
    holds:
      "Each version of a project's Wiki: blocks, authors, reasons and changes; the last 20 stay",
    exported: false,
    why: 'Projects need their own ZIP part first; a team imported elsewhere makes them again',
    eraseTeam: (teamId) => versions().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: async (userId) => {
      await eraseOwnProjectRows(versions(), userId)
      await versions().updateMany({ author: userId }, { $set: { author: '' } })
      await versions().updateMany({ 'blocks.by': userId }, [
        { $set: { blocks: stripBlocks(userId) } },
      ])
    },
  },
]
