// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Word search over the memories a person already lists in Settings (MEP-1560).
import { literalPattern } from '@/mexerica/personal-notes/model'

import { playbookToItem, VISIBLE_PLAYBOOK_STATUSES } from '../records-api-items'

import { playbookScope } from './availability'
import {
  agentMemories,
  LIVE_RECORD_FILTER,
  memoryRecordAccessFilter,
  memorySessionAccessFilter,
  teamMemories,
} from './shared'

import type { FoundMemory } from '../../memory-slots/types-records'

const MAX_TIME_MS = 3_000

/** Every word in one of the fields, whatever its order. */
const everyWord = (words: string[], fields: string[]) =>
  words.map((word) => ({ $or: fields.map((field) => ({ [field]: literalPattern(word) })) }))

/**
 * Personal memories only of their owner in this team, team ones only of this team, as the list
 * shows them; one kept to a single conversation is never found here.
 */
export async function searchMemoryRows(input: {
  userId: string
  teamId: string
  words: string[]
  limit: number
}): Promise<FoundMemory[]> {
  const { userId, teamId, words, limit } = input
  const methods = await playbookScope(teamId, { userId }, 'manage')
  const [records, playbooks] = await Promise.all([
    agentMemories()
      .find(
        {
          ...LIVE_RECORD_FILTER,
          $and: [
            memoryRecordAccessFilter(userId, teamId),
            memorySessionAccessFilter(),
            ...everyWord(words, ['title', 'text']),
          ],
        },
        { projection: { hybridVector: 0 }, maxTimeMS: MAX_TIME_MS },
      )
      .sort({ updatedAt: -1, _id: -1 })
      .limit(limit)
      .toArray(),
    teamMemories()
      .find(
        {
          ...methods,
          status: { $in: [...VISIBLE_PLAYBOOK_STATUSES] },
          $and: everyWord(words, ['gene.title', 'gene.triggerSignals']),
        },
        { projection: { hybridVector: 0 }, maxTimeMS: MAX_TIME_MS },
      )
      .sort({ updatedAt: -1, _id: -1 })
      .limit(limit)
      .toArray(),
  ])

  return [
    ...records.map((row) => ({
      id: row._id.toHexString(),
      scope: row.scope,
      title: row.title ?? '',
      text: row.text,
      updatedAt: row.updatedAt.toISOString(),
    })),
    ...playbooks.map((row) => ({
      id: row._id.toHexString(),
      scope: 'team' as const,
      title: row.gene.title,
      text: playbookToItem(row).text,
      updatedAt: row.updatedAt.toISOString(),
    })),
  ]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, limit)
}
