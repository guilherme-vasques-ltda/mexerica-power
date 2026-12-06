// What the commercial server bills: the managed minutes each person used past the free ones, per
// month, without content. Only the operator's server serves it, behind its own token, and nothing
// else can be read with that token. An entry is served until the commercial server confirms it
// read it, so one written late is never skipped and one confirmed is never billed twice.
// Translation characters share the ledger under `unit: 'chars'`; they are served only when asked
// for with `?unit=chars`, so a reader that knows only minutes never sees them.
import { createHash, timingSafeEqual } from 'node:crypto'

import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'
import { accountsWithDeletionRequested } from '@/mexerica/voice/key-store'

import { ensureTranscriptionIndexes, transcriptionLedger } from './store'

import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'

const PAGE = 1000
const unreadQuery = z
  .object({
    limit: z.coerce.number().int().min(1).max(PAGE).default(500),
    unit: z.enum(['minutes', 'chars']).default('minutes'),
  })
  .strict()
const readBody = z.object({ ids: z.array(z.string().min(1).max(200)).min(1).max(PAGE) }).strict()

const digest = (value: string) => createHash('sha256').update(value).digest()

/** Mounted at `/mexerica-transcription-ledger`; answers 404 on any server without the token. */
export function createTranscriptionLedgerRoutes(
  settings: () => MexericaTranscriptionSettings = () => config.mexericaTranscription,
) {
  return new Hono()
    .use('*', async (c, next) => {
      const { enabled, managedKey, ledgerToken } = settings()

      if (!enabled || !managedKey || !ledgerToken) {
        throw new AppError(404, 'not_found', 'Not found')
      }
      const given = /^Bearer (.+)$/.exec(c.req.header('Authorization') ?? '')?.[1] ?? ''

      if (!timingSafeEqual(digest(given), digest(ledgerToken))) {
        throw new AppError(401, 'unauthorized', 'Invalid ledger token')
      }
      c.header('Cache-Control', 'no-store')
      await next()
    })
    .get('/entries', zv('query', unreadQuery), async (c) => {
      await ensureTranscriptionIndexes()
      const { limit, unit } = c.req.valid('query')
      const page = await transcriptionLedger()
        .find({ readAt: { $exists: false }, unit: unit === 'chars' ? 'chars' : { $exists: false } })
        .sort({ at: 1, _id: 1 })
        .limit(limit)
        .toArray()
      // An entry written as its account was being erased is never served, and goes now.
      const erased = await accountsWithDeletionRequested(page.map((entry) => entry.userId))
      const entries = page.filter((entry) => !erased.has(entry.userId))

      if (erased.size > 0) {
        await transcriptionLedger().deleteMany({ userId: { $in: [...erased] } })
      }

      return c.json({
        entries: entries.map(({ _id, userId, month, minutes, chars, at }) => ({
          id: _id,
          userId,
          month,
          ...(unit === 'chars' ? { unit, chars } : { minutes }),
          at,
        })),
      })
    })
    .post('/entries/read', zv('json', readBody), async (c) => {
      const { modifiedCount } = await transcriptionLedger().updateMany(
        { _id: { $in: c.req.valid('json').ids }, readAt: { $exists: false } },
        { $set: { readAt: new Date() } },
      )

      return c.json({ read: modifiedCount })
    })
}
