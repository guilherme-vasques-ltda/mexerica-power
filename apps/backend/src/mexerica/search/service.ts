// Original clean-room implementation for Mexerica (MEP-898).
import { ACCESS_PROJECTION, readableByFilter } from '@/lib/agent/db/access'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { NOT_BERGA } from '@/mexerica/berga/marker'
import { NOT_SKYBERGA_CHAT } from '@/mexerica/skyberga/chat-marker'

import { isSearchBackfillPending } from './backfill'
import { scheduleSessionMessagesDelete } from './indexer'
import {
  decodeSearchCursor,
  encodeSearchCursor,
  parseSearchQuery,
  querySignature,
} from './query-sanitize'
import { closedFiles, fileSearchTurn, fileText, unreadFiles } from './file-text'
import { readCandidateBatches, prepareCandidate, searchHit } from './search-candidates'
import { rankCandidatesByRrf } from './ranking'
import { textHasAnyWord } from './snippet'
import { messageSearchIndex } from './store'

import type { ScoredSearchDoc, SearchConvDoc } from './ranking'
import type { SearchCandidate } from './search-candidates'
import type { MessageSearchQuery, MessageSearchResponse } from './types'

const READABLE_FAST_PATH_LIMIT = 2_000
const TEXT_QUERY_BATCH_LIMIT = 200
const FALLBACK_MAX_BATCHES = 4
const MONGO_SEARCH_MAX_TIME_MS = 3_000

export type MessageSearchServiceDeps = {
  conversationsCollection?: () => ReturnType<typeof agentConversations>
  messagesCollection?: () => ReturnType<typeof agentMessages>
  messageSearchIndexCollection?: () => ReturnType<typeof messageSearchIndex>
  isBackfillPending?: () => Promise<boolean>
  scheduleDelete?: (args: { sessionId: string; teamId?: string; messageIds?: string[] }) => void
}

const CONV_SEARCH_PROJECTION = {
  ...ACCESS_PROJECTION,
  sessionId: 1,
  title: 1,
  firstMessage: 1,
  agentRuntime: 1,
  runtimeId: 1,
} as const

function buildConvFilter(query: MessageSearchQuery): Record<string, unknown> {
  const filter: Record<string, unknown> = {
    teamId: query.teamId,
    $and: [readableByFilter(query.viewerUserId)],
    botTopicOf: { $exists: false },
    external: { $exists: false },
    ...NOT_BERGA,
    ...NOT_SKYBERGA_CHAT,
    'metadata.trigger.id': { $exists: false },
  }

  if (query.ownerId) filter.userId = query.ownerId
  if (query.archived === 'exclude') {
    filter.archivedAt = { $exists: false }
    filter[`memberArchivedAt.${query.viewerUserId}`] = { $exists: false }
  } else if (query.archived === 'only') {
    filter.archivedAt = { $exists: true }
  }

  return filter
}

async function fetchCandidates(args: {
  query: MessageSearchQuery
  tokens: readonly string[]
  mongoSearch: string
  offset: number
  convFilter: Record<string, unknown>
  convCol: ReturnType<typeof agentConversations>
  idxCol: ReturnType<typeof messageSearchIndex>
}): Promise<{ candidates: SearchCandidate[]; convBySession: Map<string, SearchConvDoc> }> {
  const readable = (await args.convCol
    .find(args.convFilter, { projection: CONV_SEARCH_PROJECTION })
    .limit(READABLE_FAST_PATH_LIMIT + 1)
    .toArray()) as SearchConvDoc[]

  if (readable.length === 0) return { candidates: [], convBySession: new Map() }

  const all = readable.length <= READABLE_FAST_PATH_LIMIT
  const channels = all
    ? readable.filter((conv) => conv.kind === 'channel')
    : ((await args.convCol
        .find({ ...args.convFilter, kind: 'channel' }, { projection: CONV_SEARCH_PROJECTION })
        .limit(READABLE_FAST_PATH_LIMIT)
        .toArray()) as SearchConvDoc[])
  const closed = closedFiles(
    channels.map((conv) => conv.sessionId),
    args.query.viewerUserId,
  )
  const findOpen = (where: object, batch = 0) =>
    args.idxCol
      .find(
        {
          teamId: args.query.teamId,
          ...where,
          $nor: [closed],
          $text: { $search: args.mongoSearch },
        },
        {
          projection: { ...fileText(args.query), score: { $meta: 'textScore' } },
          maxTimeMS: MONGO_SEARCH_MAX_TIME_MS,
        },
      )
      .sort({ score: { $meta: 'textScore' }, messageCreatedAt: -1, _id: 1 })
      .skip(batch * TEXT_QUERY_BATCH_LIMIT)
      .limit(TEXT_QUERY_BATCH_LIMIT)

  // Mongo's text search reads every file's text, so messages with a file closed to this person are
  // matched here, by their visible words alone: neither the results nor their order tell of the rest.
  const findClosed = async (where: object) => {
    const docs = await args.idxCol
      .find(
        {
          teamId: args.query.teamId,
          ...where,
          'attachments.groupId': { $exists: true },
          $and: [closed],
        },
        { projection: fileText({}), maxTimeMS: MONGO_SEARCH_MAX_TIME_MS },
      )
      .toArray()

    return docs
      .filter((doc) => textHasAnyWord(`${doc.messageText}\n${doc.attachmentNames}`, args.tokens))
      .sort((a, b) => b.messageCreatedAt.getTime() - a.messageCreatedAt.getTime())
      .map((doc): ScoredSearchDoc => ({ ...doc, attachmentText: '', score: 0 }))
  }

  const convBySession = new Map(all ? readable.map((conv) => [conv.sessionId, conv]) : [])
  const candidates: SearchCandidate[] = []
  const collect = (docs: ScoredSearchDoc[]) => {
    for (const doc of docs) {
      const candidate = prepareCandidate(
        doc,
        convBySession.get(doc.sessionId),
        args.query,
        args.tokens,
      )

      if (candidate) candidates.push(candidate)
    }
  }

  if (all) {
    const where = { sessionId: { $in: [...convBySession.keys()] } }

    for await (const docs of readCandidateBatches(findOpen(where), args.query.inFiles))
      collect(docs)
    collect((await findClosed(where)).slice(0, TEXT_QUERY_BATCH_LIMIT))

    return { candidates, convBySession }
  }

  const readableOnly = async (docs: ScoredSearchDoc[]) => {
    if (!docs.length) return docs
    const sessionIds = [...new Set(docs.map((doc) => doc.sessionId))]
    const verified = (await args.convCol
      .find(
        { ...args.convFilter, sessionId: { $in: sessionIds } },
        { projection: CONV_SEARCH_PROJECTION },
      )
      .toArray()) as SearchConvDoc[]
    const readableIds = new Set(verified.map((conv) => conv.sessionId))

    for (const conv of verified) convBySession.set(conv.sessionId, conv)

    return docs.filter((doc) => readableIds.has(doc.sessionId))
  }
  const where = args.query.ownerId ? { ownerUserId: args.query.ownerId } : {}
  const targetCount = args.offset + args.query.limit + 15
  let acceptedCount = 0

  for (let batch = 0; batch < FALLBACK_MAX_BATCHES; batch += 1) {
    let rawCount = 0

    for await (const docs of readCandidateBatches(findOpen(where, batch), args.query.inFiles)) {
      rawCount += docs.length
      const accepted = await readableOnly(docs)

      acceptedCount += accepted.length
      collect(accepted)
    }
    if (acceptedCount >= targetCount || rawCount < TEXT_QUERY_BATCH_LIMIT) break
  }
  const visible = await readableOnly(await findClosed(where))

  collect(visible.slice(0, TEXT_QUERY_BATCH_LIMIT))

  return { candidates, convBySession }
}

async function filterLiveMessages(args: {
  candidates: SearchCandidate[]
  teamId: string
  msgCol: ReturnType<typeof agentMessages>
  scheduleDelete: (payload: { sessionId: string; teamId?: string; messageIds?: string[] }) => void
}): Promise<SearchCandidate[]> {
  if (args.candidates.length === 0) return []
  const keys = args.candidates.map((item) => ({
    sessionId: item.doc.sessionId,
    messageId: item.doc.messageId,
  }))
  const liveDocs = await args.msgCol
    .find({ $or: keys }, { projection: { _id: 0, sessionId: 1, messageId: 1 } })
    .toArray()
  const liveSet = new Set(liveDocs.map((row) => `${row.sessionId}:${row.messageId}`))
  const staleBySession = new Map<string, string[]>()
  const kept: SearchCandidate[] = []

  for (const item of args.candidates) {
    const key = `${item.doc.sessionId}:${item.doc.messageId}`

    if (liveSet.has(key)) {
      kept.push(item)
      continue
    }
    const list = staleBySession.get(item.doc.sessionId) ?? []

    list.push(item.doc.messageId)
    staleBySession.set(item.doc.sessionId, list)
  }

  for (const [sessionId, messageIds] of staleBySession) {
    args.scheduleDelete({ teamId: args.teamId, sessionId, messageIds })
  }

  return kept
}

export const searchTeamMessages = (
  query: MessageSearchQuery,
  deps?: MessageSearchServiceDeps,
): Promise<MessageSearchResponse> =>
  query.inFiles ? fileSearchTurn(() => runSearch(query, deps)) : runSearch(query, deps)

async function runSearch(
  query: MessageSearchQuery,
  deps?: MessageSearchServiceDeps,
): Promise<MessageSearchResponse> {
  const parsed = parseSearchQuery(query.q)
  const qh = querySignature({
    normalized: parsed.normalized,
    match: query.match,
    archived: query.archived,
    ownerId: query.ownerId,
    inFiles: query.inFiles,
  })
  const offset = query.cursor ? decodeSearchCursor(query.cursor, qh) : 0
  const checkPending = deps?.isBackfillPending ?? isSearchBackfillPending

  if (parsed.tooShort || parsed.tokens.length === 0) {
    return { hits: [], nextCursor: null, hasMore: false, indexingPending: await checkPending() }
  }

  const convCol = (deps?.conversationsCollection ?? agentConversations)()
  const msgCol = (deps?.messagesCollection ?? agentMessages)()
  const idxCol = (deps?.messageSearchIndexCollection ?? messageSearchIndex)()
  const scheduleDelete = deps?.scheduleDelete ?? scheduleSessionMessagesDelete
  const { candidates, convBySession } = await fetchCandidates({
    query,
    tokens: parsed.tokens,
    mongoSearch: parsed.mongoSearch,
    offset,
    convFilter: buildConvFilter(query),
    convCol,
    idxCol,
  })

  const ranked = rankCandidatesByRrf(candidates)
  const window = ranked.slice(offset, offset + query.limit + 10)
  const live = await filterLiveMessages({
    candidates: window,
    teamId: query.teamId,
    msgCol,
    scheduleDelete,
  })
  const hasMore = live.length > query.limit || ranked.length > offset + window.length
  const pageItems = live.slice(0, query.limit)
  const nextCursor = hasMore ? encodeSearchCursor(offset + pageItems.length, qh) : null

  return {
    hits: pageItems.map(searchHit),
    nextCursor,
    hasMore,
    indexingPending: await checkPending(),
    ...(query.inFiles && !query.cursor
      ? { files: { unread: await unreadFiles(query, convBySession) } }
      : {}),
  }
}
