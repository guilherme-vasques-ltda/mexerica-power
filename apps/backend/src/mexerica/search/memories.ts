// The Memories source of ⌘K (MEP-1560): what the person already sees in Settings, found by word.
import { resolveRecordsProvider } from '@/lib/agent/memory-slots/records-wire'
import { AppError } from '@/lib/errors'

import { buildSafeSnippet } from './snippet'

import type { FoundMemory } from '@/lib/agent/memory-slots/types-records'

export type MemorySearchItem = Omit<FoundMemory, 'text'> & { snippet: string }
export type MemorySearchResponse = { items: MemorySearchItem[]; hasMore: boolean }

const LIMIT = 20
const TITLE_CHARS = 120

export async function searchMemoryList(
  viewer: { userId: string; teamId: string },
  query: string,
): Promise<MemorySearchResponse> {
  const words = query.split(/\s+/u).filter(Boolean).slice(0, 12)

  if (!words.length) return { items: [], hasMore: false }
  const records = resolveRecordsProvider()?.provider.records

  if (!records?.search) throw new AppError(404, 'not_found', 'Memory search is unavailable')
  const found = await records.search({ ...viewer, words, limit: LIMIT + 1 })

  return {
    items: found.slice(0, LIMIT).map(({ text, title, ...item }) => ({
      ...item,
      title: title.slice(0, TITLE_CHARS),
      snippet: buildSafeSnippet(text, words).snippet,
    })),
    hasMore: found.length > LIMIT,
  }
}
