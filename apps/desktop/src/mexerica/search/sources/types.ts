/** The places ⌘K looks in besides Bots, tasks, messages and the Inbox (MEP-1560), in list order. */
export const SOURCE_KEYS = ['documents', 'wiki', 'files', 'memories', 'skills', 'notes'] as const
export type SourceKey = (typeof SOURCE_KEYS)[number]

export type SourceTarget =
  | { kind: 'documents' | 'wiki' | 'notes'; id: string }
  | { kind: 'files'; projectId: string; path: string }
  | { kind: 'skills'; scope: 'personal' | 'team'; name: string }
  /** `word` is in the memory's text: the memories page filters by it. */
  | { kind: 'memories'; scope: 'personal' | 'team'; word: string }

export type SourceItem = {
  key: string
  title: string
  preview?: string
  meta: string
  target: SourceTarget
}

export type SourceFound = {
  items: SourceItem[]
  /** How many matched; with `more`, at least this many. */
  count: number
  more: boolean
  /** What this search did not look at, in the person's words. */
  unseen: string[]
}

export type SourceGroup = { key: SourceKey; found: SourceFound }

export type SourceSearch = {
  groups: SourceGroup[]
  pending: SourceKey[]
  failed: SourceKey[]
  retry: () => void
}

export const NO_SOURCES: SourceSearch = { groups: [], pending: [], failed: [], retry: () => {} }

/** How many items one source lists, and how many of them before the person picks the source. */
export const SOURCE_LIMIT = 20
export const SOURCE_PREVIEW = 5
