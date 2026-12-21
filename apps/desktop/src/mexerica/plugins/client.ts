// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { CatalogResult } from '../../../shared/mexerica/plugin-catalog.ts'
import type {
  ExternalOverview,
  ExternalThread,
  ExternalThreadDetail,
  PluginOp,
  Snapshot,
} from './contract.ts'

/** Never cache a mutation response: it may contain plans from other sessions. */
export function readPluginSnapshot(teamId: string, sessionId?: string): Promise<Snapshot> {
  const list: PluginOp = { kind: 'list', ...(sessionId ? { sessionId } : {}) }

  return window.api.mexericaPlugins(teamId, list)
}

/** The platform catalog when the server has one; otherwise `{ available: false }` and the old view stays. */
export function readPluginCatalog(teamId: string): Promise<CatalogResult> {
  return window.api.mexericaPluginCatalog(teamId)
}

const STATUSES = new Set(['working', 'waiting', 'idle', 'failed'])
const text = (value: unknown, max: number) =>
  typeof value === 'string' ? value.slice(0, max) : undefined

function externalThread(value: unknown): ExternalThread | null {
  const raw = value as Record<string, unknown> | null

  if (!raw || typeof raw.id !== 'string' || !STATUSES.has(String(raw.status))) return null
  const captain = text(raw.captain, 60)
  const owner = text(raw.owner, 60)
  const issue = text(raw.issue, 20)

  return {
    id: raw.id.slice(0, 191),
    title: text(raw.title, 120) ?? '',
    status: raw.status as ExternalThread['status'],
    needsYou: raw.needsYou === true,
    lastActivityAt: text(raw.lastActivityAt, 40) ?? null,
    ...(captain ? { captain } : {}),
    ...(owner ? { owner } : {}),
    ...(issue ? { issue } : {}),
  }
}

/** Everything running in a linked service project, read as the person; data, never commands. */
export async function readExternalOverview(teamId: string, id: string): Promise<ExternalOverview> {
  const value = (await window.api.mexericaPlugins(teamId, {
    kind: 'projectOverview',
    id,
  })) as unknown
  const reply = value as { overview?: Record<string, unknown>; readAt?: unknown; stale?: unknown }
  const overview = reply?.overview
  const readAt = typeof reply?.readAt === 'string' ? reply.readAt.slice(0, 40) : undefined
  const threads = Array.isArray(overview?.threads) ? overview.threads : []

  return {
    threads: threads.flatMap((item: unknown) => {
      const thread = externalThread(item)

      return thread ? [thread] : []
    }),
    archived: typeof overview?.archived === 'number' ? overview.archived : 0,
    more: overview?.more === true,
    ...(readAt ? { readAt } : {}),
    ...(reply?.stale === true ? { stale: true } : {}),
  }
}

export async function readExternalThread(
  teamId: string,
  id: string,
  thread: string,
): Promise<ExternalThreadDetail | null> {
  const value = (await window.api.mexericaPlugins(teamId, {
    kind: 'projectThread',
    id,
    thread,
  })) as unknown
  const raw = (value as { thread?: Record<string, unknown> } | null)?.thread
  const base = externalThread(raw)

  if (!base || !raw) return null
  const reply = raw.lastReply as { text?: unknown; at?: unknown } | null

  return {
    ...base,
    lastReply:
      reply && typeof reply.text === 'string'
        ? { text: reply.text.slice(0, 3000), at: text(reply.at, 40) ?? '' }
        : null,
    activity: (Array.isArray(raw.activity) ? raw.activity : [])
      .flatMap((item: unknown) => (typeof item === 'string' ? [item.slice(0, 160)] : []))
      .slice(0, 5),
    pullRequests: (Array.isArray(raw.pullRequests) ? raw.pullRequests : [])
      .flatMap((item: unknown) =>
        typeof item === 'string' &&
        /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/u.test(item)
          ? [item]
          : [],
      )
      .slice(0, 5),
    ...(raw.incomplete === 'long_thread' ? { incomplete: 'long_thread' as const } : {}),
  }
}
