// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { AgentConversation, AgentConversationsPage } from '../../api/agent-types.ts'

// A page also carries its rows' parents (and theirs) the viewer may read but it left out.
type ReadPage = (options: {
  limit: number
  cursor?: string
  scope: 'mine' | 'shared'
  kind?: 'channel'
  archived: 'exclude'
  sort: 'activity'
}) => Promise<AgentConversationsPage & { parents?: AgentConversation[] }>

/**
 * Page size is a transport bound, never a limit on the visible chat list.
 * The agents the viewer owns or was invited to and the channels they own or
 * joined, in one order of recent activity. The server lists the two apart, so
 * channels are their own listing. Anything shared with the whole team but
 * never joined stays out.
 *
 * Given the rows `listed` before, it reads only each listing's first page (#4710). A chat
 * changes page only by new activity, which brings it to the first page; an archive, Undo or
 * rename edits the listed rows directly and lists again in full.
 *
 * A listing of more than one page gives its newest rows to `onNewest` before the later pages.
 */
export async function loadSidebarChats(
  readPage: ReadPage,
  isCurrent: () => boolean,
  listed?: AgentConversation[],
  onNewest?: (rows: AgentConversation[]) => void,
): Promise<AgentConversation[] | null> {
  // Side by side, so the list waits for the slowest listing and not for all four in turn.
  const firstPages = LISTINGS.map((listing) => readListing(readPage, listing, isCurrent, true))

  if (onNewest && !listed)
    void Promise.all(firstPages).then(
      (reads) => {
        if (isCurrent() && reads.some((read) => read?.cursor)) onNewest(newestRows(reads))
      },
      // The listing below fails with it.
      () => {},
    )
  const reads = await Promise.all(
    firstPages.map(async (firstPage, index) => {
      const read = await firstPage

      if (!read?.cursor || listed) return read
      const rest = await readListing(readPage, LISTINGS[index]!, isCurrent, false, read.cursor)

      return rest && { ...rest, rows: [...read.rows, ...rest.rows] }
    }),
  )

  if (reads.includes(null)) return null
  const conversations = merged(reads)
  // Rows at or before this time may sit on a page not read again.
  const unread = Math.max(...reads.map((read) => read?.unread ?? -Infinity))

  // A listed row missing from the first pages is gone, unless a later page may still hold it.
  for (const row of listed ?? []) {
    if (!conversations.has(row.sessionId) && activityTime(row) <= unread)
      conversations.set(row.sessionId, row)
  }

  // Agents and group chats share one list (Chats), newest activity first.
  return byActivity(conversations)
}

type Read = { rows: AgentConversation[]; unread: number; cursor?: string }

/** The listings' rows, each once: its first copy. */
function merged(reads: (Read | null)[]): Map<string, AgentConversation> {
  const conversations = new Map<string, AgentConversation>()

  for (const conversation of reads.flatMap((read) => read?.rows ?? []))
    if (!conversations.has(conversation.sessionId))
      conversations.set(conversation.sessionId, conversation)

  return conversations
}

/** Channels, and agents apart, down to where a later page may still put a row between them, with
 *  the Tasks above each: what follows is added after these rows and moves none. */
function newestRows(reads: (Read | null)[]): AgentConversation[] {
  const conversations = merged(reads)
  const unread = (channels: boolean) =>
    Math.max(
      ...LISTINGS.map((listing, index) =>
        'kind' in listing === channels ? (reads[index]?.unread ?? -Infinity) : -Infinity,
      ),
    )
  const until = { channels: unread(true), agents: unread(false) }
  const kept = new Map<string, AgentConversation>()

  for (const conversation of conversations.values()) {
    if (
      activityTime(conversation) <= until[conversation.kind === 'channel' ? 'channels' : 'agents']
    )
      continue
    let row: AgentConversation | undefined = conversation

    while (row && !kept.has(row.sessionId)) {
      kept.set(row.sessionId, row)
      row = row.parentSessionId ? conversations.get(row.parentSessionId) : undefined
    }
  }

  return byActivity(kept)
}

const byActivity = (conversations: Map<string, AgentConversation>) =>
  [...conversations.values()].sort((a, b) => activityTime(b) - activityTime(a))

const LISTINGS = [
  { scope: 'mine' },
  { scope: 'shared' },
  { scope: 'mine', kind: 'channel' },
  { scope: 'shared', kind: 'channel' },
] as const

/** One listing's rows from a cursor on, or only its first page; null once no longer current. */
async function readListing(
  readPage: ReadPage,
  listing: (typeof LISTINGS)[number],
  isCurrent: () => boolean,
  firstPageOnly: boolean,
  from?: string,
): Promise<Read | null> {
  const rows: AgentConversation[] = []
  const cursors = new Set(from ? [from] : [])
  let cursor = from

  do {
    const page = await readPage({
      limit: 100,
      ...listing,
      archived: 'exclude',
      sort: 'activity',
      ...(cursor ? { cursor } : {}),
    })

    if (!isCurrent()) return null
    // A row never lists without the Tasks above it, wherever they sit in the listings.
    rows.push(...page.conversations, ...(page.parents ?? []))
    cursor = page.nextCursor ?? undefined
    if (cursor && firstPageOnly) {
      const last = page.conversations.at(-1)

      return { rows, unread: last ? activityTime(last) : Infinity, cursor }
    }
    if (cursor && cursors.has(cursor)) throw new Error('Repeated conversation cursor')
    if (cursor) cursors.add(cursor)
  } while (cursor)

  return { rows, unread: -Infinity }
}

function activityTime(conversation: AgentConversation): number {
  return Date.parse(conversation.lastActiveAt) || 0
}
