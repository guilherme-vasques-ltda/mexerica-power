// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the origin's file plus the Mexerica changes */
import { NOT_BERGA } from '@/mexerica/berga/marker'
import { NOT_IN_A_ROW } from '@/mexerica/chat-list/row-fields'

import { lifecycleFilterQuery } from '@/mexerica/conversation-lifecycle/params'
import { NOT_PROJECT_BOT } from '@/mexerica/projects/bot-marker'
import { NOT_SKYBERGA_CHAT } from '@/mexerica/skyberga/chat-marker'
import { projectListing } from '@/mexerica/projects/bot-wall'
import { HOLDS_ENDING_CARD, endsCloudComputers } from '@/mexerica/cloud-work/ending-card'
import { reservedViewFor } from '@/mexerica/reserved-bots/boundary'

import { readableByFilter } from './access'
import { withoutBotWork } from './bot-work'
import { after, decodeCursor, encodeCursor } from './conversations-cursor'
import { attentionRows } from './one-card-per-desktop'
import { OPEN_INPUT_REQUEST_FILTER } from './pending-decision'
import { linkSearch, loadLinks } from './resource-links'
import { agentConversations } from './shared'

import type { ConversationLifecycleState } from '@/mexerica/conversation-lifecycle/contract'
import type { TaskCompletionListing } from '@/mexerica/task-completion/list'
import type { AgentConversation } from './shared'
import type { Filter, FindOptions, WithId } from 'mongodb'

/** A sign-in ask holds its requester's messages this long; after that they run as usual. */
export const ASK_OPEN_MS = 60 * 60_000

export type ConversationsScope = 'mine' | 'team' | 'shared'
export type ConversationsArchivedFilter = 'exclude' | 'only'
export type ConversationsSort = 'activity' | 'created' | 'archived'

const CONVERSATION_SORT_FIELDS = {
  activity: 'lastActiveAt',
  created: 'createdAt',
  archived: 'archivedAt',
} as const satisfies Record<ConversationsSort, keyof AgentConversation>

// A listing belongs to one team. An absent teamId used to silently mix every team's chats.
export async function getConversations(
  viewerUserId: string,
  options: {
    teamId: string
    limit?: number
    cursor?: string
    scope?: ConversationsScope
    /** Restrict to one team member's conversations, for the Chats reader's
     *  member filter. Only meaningful in team scope, where every member's
     *  conversations are already visible. */
    ownerId?: string
    search?: string
    /** Sort newest-first by recent activity (default), creation time, or
     *  archive time — the last lists archived conversations only. */
    sort?: ConversationsSort
    // Omitted = archived and unarchived both list (existing consumers keep
    // seeing everything); 'exclude' powers the sidebar, 'only' the archive.
    archived?: ConversationsArchivedFilter
    /** Trigger runs, not their threads. Omitted lists Chats; an empty group matches nothing. */
    triggerIds?: string[]
    parentSessionId?: string // Only threads nested under this conversation: its sub-agents.
    /** The Inbox: only conversations waiting on a decision, trigger runs included. */
    pendingDecision?: boolean
    /** Chat question cards include initial setup; the Inbox excludes it. */
    includeOnboarding?: boolean
    /** Also return the rows' parents that another page would list. */
    withParents?: boolean
    /** Mexerica: for list rows alone, without the stored fields no row shows. */
    rowsOnly?: true
    /** Channels instead of agent conversations. Lists never mix the two. */
    channels?: boolean
    /** Only Bots: agent conversations with a face, wherever they fall in the history. */
    bots?: boolean
    lifecycle?: ConversationLifecycleState
    taskCompletion?: TaskCompletionListing
    /**
     * Mexerica (MEP-1574): the listing is for an agent, given as its own session ('' when unknown).
     * What sits inside another Bot's reserved boundary is left out; the reserved Bots stay as rows
     * for the caller to show as stubs, except under a text search, which would read their text.
     */
    reservedFrom?: string
    /** With `reservedFrom`: the reserved Bots are left out too, for a caller that shows no stubs. */
    hideReservedBots?: true
    /** Intersect the viewer's grants with the active agent turn's audience before matching text. */
    audienceFilter?: Filter<AgentConversation>
  },
): Promise<{
  conversations: AgentConversation[]
  /** Only with `withParents`; see listedParents. */
  parents: AgentConversation[]
  nextCursor: string | null
  hasMore: boolean
}> {
  if (!options.teamId) throw new Error('getConversations requires a teamId')
  const limit = options.limit ?? 20
  // Scoping rules:
  //   'mine'   → only the viewer's chats within that team (default — what
  //              "Recent" intuitively means to the viewer)
  //   'team'   → every team member's chats (old default; opt-in now)
  //   'shared' → chats the viewer joined but does not own. The complement of
  //              'mine' within what the sidebar shows, so the two lists
  //              together never repeat a conversation.
  const scope: ConversationsScope = options.scope ?? 'mine'
  const archivedForMe = `memberArchivedAt.${viewerUserId}`
  const sortField = CONVERSATION_SORT_FIELDS[options.sort ?? 'activity']
  const reserved =
    options.reservedFrom === undefined
      ? undefined
      : await reservedViewFor(options.teamId, options.reservedFrom)
  const shown =
    options.hideReservedBots || options.search?.trim() ? undefined : new Set(reserved?.roots)
  const query: Record<string, unknown> = {
    teamId: options.teamId,
    // Kept apart from the search $or below, which would otherwise replace it.
    $and: [readableByFilter(viewerUserId, shown)],
    kind: options.channels ? 'channel' : { $ne: 'channel' },
    // A Slack channel's record is the Bots' alone: no listing shows it to anyone.
    external: { $exists: false },
  }

  if (options.audienceFilter) (query.$and as unknown[]).push(options.audienceFilter)
  if (reserved) {
    const hidden = shown ? reserved.hide : [...reserved.hide, ...reserved.roots]

    if (hidden.length) (query.$and as unknown[]).push({ sessionId: { $nin: hidden } })
  }
  // Mexerica (MEP-1974): a project's Bot, and what it opened, lists its own project only.
  if (options.reservedFrom) Object.assign(query, await projectListing(options.reservedFrom))
  if (scope === 'mine') query.userId = viewerUserId
  if (scope === 'shared') {
    query.participantIds = viewerUserId
    query.userId = { $ne: viewerUserId }
  }

  // Narrowing team scope to one member reads the same as 'mine' with someone
  // else's id, limited like every scope to what the viewer may read.
  if (scope === 'team' && options.ownerId) query.userId = options.ownerId
  if (options.parentSessionId) query.parentSessionId = options.parentSessionId
  if (options.bots) query.avatar = { $exists: true }
  // BERGA has its own entry; its open questions still reach the Inbox.
  // A project's Bot opens from its project (MEP-1974), and its questions reach the Inbox too.
  if (!options.pendingDecision) Object.assign(query, NOT_BERGA, NOT_PROJECT_BOT)
  query.botTopicOf = { $exists: false }
  Object.assign(query, NOT_SKYBERGA_CHAT)
  if (!options.pendingDecision)
    query['metadata.trigger.id'] = options.triggerIds
      ? { $in: options.triggerIds }
      : { $exists: false }
  if (options.triggerIds) query.parentSessionId ??= { $exists: false }
  if (options.archived === 'only' || options.sort === 'archived') {
    query.archivedAt = { $exists: true }
  } else if (options.archived === 'exclude') {
    query.archivedAt = { $exists: false }
    query[archivedForMe] = { $exists: false }
  }
  const search = options.search?.trim()
  const lifecycle =
    !search && !options.pendingDecision && options.sort !== 'archived'
      ? options.lifecycle
      : undefined

  // Search looks through every conversation, settled and snoozed included (MEP-1385).
  if (lifecycle)
    (query.$and as unknown[]).push(
      lifecycleFilterQuery(lifecycle, viewerUserId, new Date(), Boolean(options.taskCompletion)),
    )
  if (search) query.$or = await linkSearch(options.teamId, search)
  // A row's parents are listed whether or not they wait on anything: a question
  // nests under every conversation above it, as a thread does.
  const filters = { ...query, $and: [...(query.$and as unknown[])] }

  // Mexerica: an archived Task is in the Inbox only for the card its computer's end left there.
  // Its parents stay listed by the filter above, unarchived.
  if (options.pendingDecision && options.archived === 'exclude' && endsCloudComputers()) {
    delete query.archivedAt
    ;(query.$and as unknown[]).push({
      $or: [{ archivedAt: { $exists: false } }, HOLDS_ENDING_CARD],
    })
  }

  if (options.pendingDecision)
    inboxFilter(
      query,
      viewerUserId,
      scope === 'team' ? options.ownerId : undefined,
      options.includeOnboarding,
    )

  const cursor = options.cursor ? decodeCursor(options.cursor) : undefined
  const personal = lifecycle ? options.taskCompletion : undefined
  const read = options.rowsOnly ? { projection: NOT_IN_A_ROW } : {}
  const page = (filter: Record<string, unknown>, field: string) => {
    const match = cursor ? after(filter, field, cursor) : filter

    if (personal)
      return personal.findLifecyclePage(match, field, limit + 1, lifecycle, viewerUserId)
    if (options.sort !== 'archived')
      return agentConversations()
        .find(match, read)
        .sort({ [field]: -1, _id: -1 })
        .limit(limit + 1)
        .toArray()

    return agentConversations()
      .aggregate<WithId<AgentConversation>>([
        { $match: match },
        { $sort: { [field]: -1, _id: -1 } },
        ...withoutBotWork(options.teamId),
        { $limit: limit + 1 },
      ])
      .toArray()
  }
  // My Archived also lists the shared Tasks I archived for myself, by when I did.
  const sharedArchived = options.sort === 'archived' && scope === 'mine'
  const sortedBy = (row: AgentConversation) =>
    sharedArchived && row.userId !== viewerUserId
      ? row.memberArchivedAt?.[viewerUserId]
      : row[sortField]
  const conversations = await page(query, sortField)

  if (sharedArchived) {
    const shared = {
      ...query,
      userId: { $ne: viewerUserId },
      participantIds: viewerUserId,
      archivedAt: { $exists: false },
      [archivedForMe]: { $exists: true },
    }

    conversations.push(...(await page(shared, archivedForMe)))
    conversations.sort(
      (a, b) =>
        Number(sortedBy(b)) - Number(sortedBy(a)) ||
        (b._id.toHexString() > a._id.toHexString() ? 1 : -1),
    )
    conversations.splice(limit + 1)
  }

  const hasMore = conversations.length > limit

  if (hasMore) conversations.pop()
  const last = conversations[conversations.length - 1]
  const lastTime = last && sortedBy(last)
  const nextCursor = hasMore && last && lastTime ? encodeCursor(lastTime, last._id) : null
  const ancestors = options.withParents
    ? await listedParents(viewerUserId, scope, filters, conversations, read)
    : []
  const parents = personal
    ? await personal.keepInLifecycle(ancestors, lifecycle, viewerUserId)
    : ancestors

  await loadLinks([...conversations, ...parents])

  return {
    conversations:
      options.pendingDecision && !options.includeOnboarding
        ? attentionRows(conversations)
        : conversations,
    parents,
    nextCursor,
    hasMore,
  }
}

/**
 * The Inbox: the viewer's conversations with an open request, and any readable
 * one whose requester asked the viewer to sign its agent in.
 */
function inboxFilter(
  query: Record<string, unknown>,
  viewerUserId: string,
  ownerId?: string,
  includeOnboarding = false,
) {
  const decision: Record<string, unknown> = {
    ...OPEN_INPUT_REQUEST_FILTER,
    ...(includeOnboarding
      ? {}
      : {
          $or: [
            { botOnboarding: { $nin: ['pending', 'active'] } },
            { inputRequests: { $elemMatch: { status: 'open', category: { $ne: 'preference' } } } },
          ],
        }),
  }

  if (query.userId !== undefined) {
    decision.userId = query.userId
    delete query.userId
  }
  // Only while the ask still holds its messages.
  // Narrowed to one member like the rest of team scope, and only about the agent it runs on now.
  const asked = {
    ...(ownerId ? { userId: ownerId } : {}),
    'signInRequest.askedUserIds': viewerUserId,
    'signInRequest.askedAt': { $gt: new Date(Date.now() - ASK_OPEN_MS) },
    $expr: { $eq: ['$signInRequest.runtimeId', '$runtimeId'] },
  }

  ;(query.$and as unknown[]).push({ $or: [decision, asked] })
}

/**
 * The rows' parents, and theirs, that the same listing shows on any page, so
 * a client that pages can nest each thread under its parent right away. A parent
 * the listing would not show (archived, filtered out by the search) is not
 * returned, and the thread stays top-level, as in the desktop sidebar, which
 * nests over every page. Shared chats count beside the viewer's own: a shared
 * thread nests under the viewer's chat that opened it.
 */
async function listedParents(
  viewerUserId: string,
  scope: ConversationsScope,
  filters: Record<string, unknown>,
  rows: AgentConversation[],
  read: FindOptions,
): Promise<AgentConversation[]> {
  const query = { ...filters }

  if (scope !== 'team') {
    delete query.userId
    delete query.participantIds
    query.$and = [
      ...(filters.$and as unknown[]),
      { $or: [{ userId: viewerUserId }, { participantIds: viewerUserId }] },
    ]
  }
  const seen = new Set(rows.map((row) => row.sessionId))
  const parents: AgentConversation[] = []
  let level = rows

  // Bounded like any thread chain a client would draw.
  for (let depth = 0; depth < 10; depth++) {
    const ids = [...new Set(level.flatMap((row) => row.parentSessionId ?? []))].filter(
      (id) => !seen.has(id),
    )

    if (ids.length === 0) break
    for (const id of ids) seen.add(id)
    level = await agentConversations()
      .find({ ...query, sessionId: { $in: ids } }, read)
      .toArray()
    parents.push(...level)
  }

  return parents
}
