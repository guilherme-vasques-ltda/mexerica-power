// The Memories source of ⌘K (MEP-1560): what the person already sees in Settings, found by word.
import {
  playbookToItem,
  VISIBLE_PLAYBOOK_STATUSES,
} from '@/lib/agent/memory-native/records-api-items'
import {
  agentMemories,
  LIVE_RECORD_FILTER,
  memoryRecordAccessFilter,
  memorySessionAccessFilter,
  teamMemories,
} from '@/lib/agent/memory-native/store/shared'
import { playbookScope } from '@/lib/agent/memory-native/store/availability'

import { literalPattern } from '../personal-notes/model'

import { buildSafeSnippet } from './snippet'

import type { MemoryScope } from '@/lib/agent/memory-native/records-api-types'

export type MemorySearchItem = {
  id: string
  scope: MemoryScope
  title: string
  snippet: string
  updatedAt: string
}
export type MemorySearchResponse = { items: MemorySearchItem[]; hasMore: boolean }

const LIMIT = 20
const TITLE_CHARS = 120
const MAX_TIME_MS = 3_000

/** Every word in one of the fields, whatever its order. */
const everyWord = (words: string[], fields: string[]) =>
  words.map((word) => ({ $or: fields.map((field) => ({ [field]: literalPattern(word) })) }))

/**
 * Personal memories only of their owner in this team, team ones only of this team, as the list
 * shows them; one kept to a single conversation is never found here.
 */
export async function searchMemoryList(
  viewer: { userId: string; teamId: string },
  query: string,
): Promise<MemorySearchResponse> {
  const { userId, teamId } = viewer
  const words = query.split(/\s+/u).filter(Boolean).slice(0, 12)

  if (!words.length) return { items: [], hasMore: false }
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
      .limit(LIMIT + 1)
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
      .limit(LIMIT + 1)
      .toArray(),
  ])
  const found = [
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
  ].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))

  return {
    items: found.slice(0, LIMIT).map(({ text, title, ...item }) => ({
      ...item,
      title: title.slice(0, TITLE_CHARS),
      snippet: buildSafeSnippet(text, words).snippet,
    })),
    hasMore: found.length > LIMIT,
  }
}
