// Original clean-room implementation for Mexerica (MEP-898).
import { ACCESS_PROJECTION, readableByFilter, readsConversation } from '@/lib/agent/db/access'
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
import { closedFiles, fileSearchTurn, fileText, textForViewer, unreadFiles } from './file-text'
import { classifySearchMatch, rankCandidatesByRrf, toMessageSearchHit } from './ranking'
import { textHasAnyToken, textHasAnyWord } from './snippet'
import { messageSearchIndex } from './store'

import type { ClassifiedSearchCandidate, ScoredSearchDoc, SearchConvDoc } from './ranking'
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
}): Promise<{ docs: ScoredSearchDoc[]; convBySession: Map<string, SearchConvDoc> }> {
  const readable = (await args.convCol
    .find(args.convFilter, { projection: CONV_SEARCH_PROJECTION })
    .limit(READABLE_FAST_PATH_LIMIT + 1)
    .toArray()) as SearchConvDoc[]

  if (readable.length === 0) return { docs: [], convBySession: new Map() }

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
      .toArray() as Promise<ScoredSearchDoc[]>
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

  if (all) {
    const convBySession = new Map(readable.map((conv) => [conv.sessionId, conv]))
    const where = { sessionId: { $in: [...convBySession.keys()] } }
    const [open, visible] = await Promise.all([findOpen(where), findClosed(where)])

    return { docs: [...open, ...visible.slice(0, TEXT_QUERY_BATCH_LIMIT)], convBySession }
  }

  const convBySession = new Map<string, SearchConvDoc>()
  const readableOnly = async (docs: ScoredSearchDoc[]) => {
    const sessionIds = [...new Set(docs.map((doc) => doc.sessionId))]
    const verified = (await args.convCol
      .find(
        { ...args.convFilter, sessionId: { $in: sessionIds } },
        { projection: CONV_SEARCH_PROJECTION },
      )
      .toArray()) as SearchConvDoc[]

    for (const conv of verified) convBySession.set(conv.sessionId, conv)

    return docs.filter((doc) => convBySession.has(doc.sessionId))
  }
  const where = args.query.ownerId ? { ownerUserId: args.query.ownerId } : {}
  const accepted: ScoredSearchDoc[] = []
  const targetCount = args.offset + args.query.limit + 15

  for (let batch = 0; batch < FALLBACK_MAX_BATCHES; batch += 1) {
    const rawBatch = await findOpen(where, batch)

    if (rawBatch.length === 0) break
    accepted.push(...(await readableOnly(rawBatch)))
    if (accepted.length >= targetCount || rawBatch.length < TEXT_QUERY_BATCH_LIMIT) break
  }
  const visible = await readableOnly(await findClosed(where))

  return { docs: [...accepted, ...visible.slice(0, TEXT_QUERY_BATCH_LIMIT)], convBySession }
}

async function filterLiveMessages(args: {
  candidates: ClassifiedSearchCandidate[]
  teamId: string
  msgCol: ReturnType<typeof agentMessages>
  scheduleDelete: (payload: { sessionId: string; teamId?: string; messageIds?: string[] }) => void
}): Promise<ClassifiedSearchCandidate[]> {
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
  const kept: ClassifiedSearchCandidate[] = []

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
  const { docs, convBySession } = await fetchCandidates({
    query,
    tokens: parsed.tokens,
    mongoSearch: parsed.mongoSearch,
    offset,
    convFilter: buildConvFilter(query),
    convCol,
    idxCol,
  })

  const classified: ClassifiedSearchCandidate[] = []

  for (const doc of docs) {
    const conv = convBySession.get(doc.sessionId)

    if (!conv || !readsConversation(conv, query.viewerUserId)) continue
    const seen = textForViewer(doc, conv, query)

    // The words may be only in a file's text this search leaves out.
    if (
      seen.hidden &&
      !textHasAnyToken(
        `${doc.messageText}\n${doc.attachmentNames}\n${seen.doc.attachmentText}`,
        parsed.tokens,
      )
    )
      continue
    const match = classifySearchMatch(seen.doc, parsed.tokens, query.match)

    if (!match) continue
    classified.push({ doc: seen.doc, conv, match })
  }

  const ranked = rankCandidatesByRrf(classified)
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
    hits: pageItems.map((item) => toMessageSearchHit(item, parsed.tokens)),
    nextCursor,
    hasMore,
    indexingPending: await checkPending(),
    ...(query.inFiles && !query.cursor
      ? { files: { unread: await unreadFiles(query, convBySession) } }
      : {}),
  }
}
