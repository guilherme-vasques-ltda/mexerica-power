// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// One read-only page of what was done for the person in this team, newest first, across the
// records that already exist. Each source keeps its own owner filter and its own retention.
import { Hono } from 'hono'
import { z } from 'zod'

import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { zv } from '@/lib/validate'

import { changes } from '../act-alone/history'
import { ALONE_DAYS } from '../act-alone/kinds'
import { createAloneRoutes } from '../act-alone/routes'

import {
  delegations,
  HISTORY_KINDS,
  newestFirst,
  receipts,
  replies,
} from './action-history-sources'
import { AUTOPILOT_AUDIT_RETENTION_DAYS } from './autopilot-audit'
import { normalizeAutopilotScope } from './autopilot-settings-policy'
import { assertMember } from './dispatch-reads'
import { NOT_BERGA } from './marker'

import type { HistoryEntry, HistoryKind } from './action-history-sources'
import type { Scope } from './proposal-store'

/** The filter value for what Berga did herself. */
const BERGA_FILTER = 'berga'
const PAGE = 40
const MAX_BOTS = 200
const SOURCES = { reply: replies, delegation: delegations, plugin: receipts, change: changes }

/** How long the shorter-lived records last, so the app never promises more than it can show. */
export const HISTORY_RETENTION_DAYS = {
  reply: AUTOPILOT_AUDIT_RETENTION_DAYS,
  plugin: 7,
  change: ALONE_DAYS,
}

const CURSOR = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z)_([\w.:-]{1,200})$/u
const historyQuery = z
  .object({
    since: z.string().datetime(),
    kind: z.enum(HISTORY_KINDS).optional(),
    bot: z
      .string()
      .regex(/^[\w.:-]{1,128}$/u)
      .optional(),
    cursor: z
      .string()
      .regex(CURSOR)
      .refine((value) => Number.isFinite(Date.parse(value.slice(0, 24))))
      .optional(),
  })
  .strict()

export type HistoryInput = z.infer<typeof historyQuery>
export type HistoryPage = {
  entries: (Omit<HistoryEntry, 'at'> & { at: string; botName?: string })[]
  nextCursor: string | null
  /** Records that could not be read now: an empty list must not pass for "nothing happened". */
  unavailable: HistoryKind[]
  /** The person's own Bots, for the filter. */
  bots: { botId: string; name: string }[]
  retentionDays: typeof HISTORY_RETENTION_DAYS
}

function wanted({ kind, bot }: HistoryInput) {
  return HISTORY_KINDS.filter(
    (each) =>
      (!kind || each === kind) &&
      (!bot || each === 'change' || (bot === BERGA_FILTER) === (each === 'reply')),
  )
}

function cursorOf(value: string | undefined) {
  const [, at, id] = CURSOR.exec(value ?? '') ?? []

  return at && id ? { at: new Date(at), id } : undefined
}

async function ownBots({ teamId, userId }: Scope) {
  const rows = await agentConversations()
    .find(
      {
        teamId,
        userId,
        avatar: { $exists: true },
        kind: { $ne: 'channel' },
        ...NOT_BERGA,
      },
      { projection: { _id: 0, sessionId: 1, title: 1 } },
    )
    .sort({ lastActiveAt: -1 })
    .limit(MAX_BOTS)
    .toArray()

  return rows.map((row) => ({ botId: row.sessionId, name: row.title }))
}

export async function readActionHistory(scope: Scope, input: HistoryInput): Promise<HistoryPage> {
  await assertMember(scope)
  const kinds = wanted(input)
  const query = {
    since: new Date(input.since),
    before: cursorOf(input.cursor),
    botId: input.bot,
    limit: PAGE + 1,
  }
  const [bots, ...reads] = await Promise.all([
    ownBots(scope),
    ...kinds.map((kind) =>
      SOURCES[kind](scope, query).catch((error: unknown) => {
        logError('mexerica.berga.history_source_failed', error, { source: kind })

        return null
      }),
    ),
  ])
  const unavailable = kinds.filter((_, index) => reads[index] === null)

  if (kinds.length && unavailable.length === kinds.length)
    throw new AppError(503, 'berga_history_unavailable', 'Could not read the history now.')
  const found = reads.flatMap((entries) => entries ?? []).sort(newestFirst)
  const shown = found.slice(0, PAGE)
  const last = shown.at(-1)
  const names = new Map(bots.map((bot) => [bot.botId, bot.name]))

  return {
    entries: shown.map((entry) => {
      const botName = entry.botId ? names.get(entry.botId) : undefined

      return { ...entry, at: entry.at.toISOString(), ...(botName ? { botName } : {}) }
    }),
    nextCursor: found.length > PAGE && last ? `${last.at.toISOString()}_${last.id}` : null,
    unavailable,
    bots,
    retentionDays: HISTORY_RETENTION_DAYS,
  }
}

/** What this server announces: the page, and what is done without asking with its undo. */
export const historyCapabilities = { history: 1, actAlone: 1 }

/** Mounted inside Berga's routes, after their sign-in checks. */
export function createActionHistoryRoutes() {
  const app = new Hono<{ Variables: { userId: string; teamId: string } }>()

  app.get('/history', zv('query', historyQuery), async (c) =>
    c.json(
      await readActionHistory(
        normalizeAutopilotScope({ userId: c.get('userId'), teamId: c.get('teamId') }),
        c.req.valid('query'),
      ),
    ),
  )
  app.route('/', createAloneRoutes())

  return app
}
