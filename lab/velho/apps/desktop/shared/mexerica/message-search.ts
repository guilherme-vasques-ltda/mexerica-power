// Original clean-room implementation for Mexerica (MEP-898).

export type MessageSearchMatchFilter = 'all' | 'message' | 'attachment'

export type MessageSearchArchivedFilter = 'exclude' | 'include' | 'only'

export type HighlightRange = {
  start: number
  end: number
}

export type MessageSearchHit = {
  sessionId: string
  conversationTitle: string
  conversationKind: 'channel' | 'agent'
  agentRuntime?: string
  runtimeId?: string
  isBot: boolean
  messageId: string
  messageIndex: number
  role: 'user' | 'assistant'
  senderName?: string
  createdAt: string
  matchSource: 'message' | 'attachment'
  attachment?: {
    fileName: string
    groupId?: string
    fileId?: string
    mimeType?: string
    /** Set when the words were found inside the file: the page the excerpt is on. */
    page?: number
    missingPages?: number[]
    /** Set when the words were found inside a .zip: the file in it the excerpt is on. */
    inside?: string
  }
  snippet: string
  matchRanges: HighlightRange[]
}

export type MessageSearchResponse = {
  hits: MessageSearchHit[]
  nextCursor: string | null
  hasMore: boolean
  indexingPending: boolean
  /** Only from a server that searches inside files: the names of the ones it could not read. */
  files?: { unread: string[] }
}

export type MessageSearchIpcResponse =
  { ok: true; value: MessageSearchResponse } | { ok: false; status: number; message: string }

export type MessageSearchParams = {
  q: string
  ownerId?: string
  match?: MessageSearchMatchFilter
  archived?: MessageSearchArchivedFilter
  /** Also search the text inside attached PDFs and .zip files. */
  inFiles?: boolean
  limit?: number
  cursor?: string
}

const SEGMENT = /^[\w.:-]{1,128}$/u
const MAX_QUERY_CHARS = 200
const MAX_CURSOR_CHARS = 256
const DEFAULT_LIMIT = 20
const MAX_LIMIT = 50
const ALLOWED_MATCH = new Set<MessageSearchMatchFilter>(['all', 'message', 'attachment'])
const ALLOWED_ARCHIVED = new Set<MessageSearchArchivedFilter>(['exclude', 'include', 'only'])

export function messageSearchRequest(
  teamId: string,
  params: MessageSearchParams,
): { method: 'GET'; path: string } {
  if (typeof teamId !== 'string' || !SEGMENT.test(teamId)) {
    throw new Error('Invalid team id')
  }

  const unchecked = params as MessageSearchParams | null | undefined

  if (!unchecked || typeof unchecked.q !== 'string') {
    throw new Error('Invalid search query')
  }

  const q = unchecked.q.trim().slice(0, MAX_QUERY_CHARS)

  if (!q) {
    throw new Error('Empty search query')
  }

  const query = new URLSearchParams({ teamId, q })

  if (unchecked.ownerId !== undefined) {
    if (typeof unchecked.ownerId !== 'string' || !SEGMENT.test(unchecked.ownerId)) {
      throw new Error('Invalid owner id')
    }
    query.set('ownerId', unchecked.ownerId)
  }

  if (unchecked.match !== undefined) {
    if (!ALLOWED_MATCH.has(unchecked.match)) throw new Error('Invalid match filter')
    query.set('match', unchecked.match)
  }

  if (unchecked.archived !== undefined) {
    if (!ALLOWED_ARCHIVED.has(unchecked.archived)) throw new Error('Invalid archived filter')
    query.set('archived', unchecked.archived)
  }

  if (unchecked.inFiles === true) query.set('inFiles', '1')

  const rawLimit = unchecked.limit ?? DEFAULT_LIMIT

  if (typeof rawLimit !== 'number' || !Number.isFinite(rawLimit)) {
    throw new Error('Invalid limit')
  }
  const limit = Math.max(1, Math.min(MAX_LIMIT, Math.trunc(rawLimit)))

  query.set('limit', String(limit))

  if (unchecked.cursor !== undefined) {
    if (
      typeof unchecked.cursor !== 'string' ||
      unchecked.cursor.length === 0 ||
      unchecked.cursor.length > MAX_CURSOR_CHARS
    ) {
      throw new Error('Invalid cursor')
    }
    query.set('cursor', unchecked.cursor)
  }

  return { method: 'GET', path: `/mexerica-search/messages?${query.toString()}` }
}

/** A file the search found, by the conversation it was sent in. */
export type FoundFile = {
  sessionId: string
  /** A channel's files open through the channel. */
  channel: boolean
  groupId: string
  fileId: string
}

/** Where the server answers with a link to the copy it kept of a file. */
export function foundFilePath(teamId: string, { sessionId, fileId }: FoundFile): string {
  if (![teamId, sessionId, fileId].every((id) => typeof id === 'string' && SEGMENT.test(id)))
    throw new Error('Invalid file')

  return `/mexerica-search/file?${new URLSearchParams({ teamId, sessionId, fileId }).toString()}`
}

export type MemorySearchResponse = {
  items: {
    id: string
    scope: 'personal' | 'team'
    title: string
    snippet: string
    updatedAt: string
  }[]
  hasMore: boolean
}

export type MemorySearchIpcResponse =
  { ok: true; value: MemorySearchResponse } | { ok: false; status: number; message: string }

export function memorySearchPath(teamId: string, query: string): string {
  if (typeof teamId !== 'string' || !SEGMENT.test(teamId)) throw new Error('Invalid team id')
  const q = typeof query === 'string' ? query.trim().slice(0, MAX_QUERY_CHARS) : ''

  if (q.length < 2) throw new Error('Search with 2 characters or more')

  return `/mexerica-search/memories?${new URLSearchParams({ teamId, q }).toString()}`
}
