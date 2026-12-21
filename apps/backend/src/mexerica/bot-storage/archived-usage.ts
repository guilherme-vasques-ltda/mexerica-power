import { config } from '@/config'
import { conversationAccess, isBot } from '@/lib/agent/db/access'
import { isAgentCaller } from '@/mexerica/berga/guard'

import { storageFiles, storageSpaces } from './store'

import type { AgentConversation, ConversationsSort } from '@/lib/agent/db'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

const ARCHIVE_USAGE_PAGE_LIMIT = 30
const FILE_LIMIT = 100
const QUERY_TIME_MS = 300

type Usage = { bytes: number; partial: boolean }

function measuredFiles(files: { state: string; size: number }[]): Usage | undefined {
  let bytes = 0
  let partial = files.length > FILE_LIMIT

  for (const file of files.slice(0, FILE_LIMIT)) {
    if (file.state === 'pending') continue
    if (
      file.state !== 'ready' ||
      !Number.isSafeInteger(file.size) ||
      file.size < 0 ||
      !Number.isSafeInteger(bytes + file.size)
    ) {
      partial = true
      continue
    }
    bytes += file.size
  }

  if (partial && bytes === 0) return undefined

  return { bytes, partial }
}

export async function archivedBotUsage(
  rows: AgentConversation[],
  teamId: string,
  userId: string,
): Promise<Record<string, Usage>> {
  const refs = rows
    .filter(
      (row) =>
        row.teamId === teamId &&
        row.archivedAt instanceof Date &&
        typeof row.avatar === 'string' &&
        !row.visualOnlyAvatar &&
        isBot(row) &&
        conversationAccess(row, userId) === 'owner',
    )
    .map((row) => row.sessionId)

  if (!refs.length || refs.length > ARCHIVE_USAGE_PAGE_LIMIT) return {}

  const spaces = await storageSpaces()
    .find(
      { teamId, kind: 'bot', ref: { $in: refs }, payerUserId: userId },
      { projection: { ref: 1 }, maxTimeMS: QUERY_TIME_MS },
    )
    .limit(refs.length)
    .toArray()
  const measures = await Promise.allSettled(
    spaces.map(async (space) => {
      const files = await storageFiles()
        .find(
          { spaceId: space._id, teamId },
          { projection: { state: 1, size: 1, _id: 0 }, maxTimeMS: QUERY_TIME_MS },
        )
        .limit(FILE_LIMIT + 1)
        .toArray()
      const usage = measuredFiles(files)

      return usage ? ([space.ref, usage] as const) : undefined
    }),
  )

  return Object.fromEntries(
    measures.flatMap((result) =>
      result.status === 'fulfilled' && result.value ? [result.value] : [],
    ),
  )
}

export async function withArchivedStorage<T extends { conversations: AgentConversation[] }>(
  c: Context<{ Variables: AuthVariables }>,
  result: T,
  {
    sort,
    scope,
    limit,
    teamId,
  }: { sort?: ConversationsSort; scope?: string; limit?: number; teamId: string },
): Promise<T & { archivedStorage?: Record<string, Usage> }> {
  if (
    sort !== 'archived' ||
    scope !== 'mine' ||
    c.req.query('archivedStorage') !== 'true' ||
    (limit ?? 20) > ARCHIVE_USAGE_PAGE_LIMIT ||
    !config.mexericaBotStorage.enabled ||
    isAgentCaller(c)
  ) {
    return result
  }
  const archivedStorage = await archivedBotUsage(
    result.conversations,
    teamId,
    c.get('userId'),
  ).catch(() => undefined)

  return archivedStorage ? { ...result, archivedStorage } : result
}
