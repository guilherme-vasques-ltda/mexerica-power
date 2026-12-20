import { AppError } from '@/lib/errors'
import { usageMonth } from '@/mexerica/transcription/store'

import { ACCOUNT_SORTS, listAccounts } from './accounts'
import { listAdminAudit, recordAdminAccess } from './audit'
import { meteringReport } from './metering'
import { adminSummary } from './metrics'
import { MONTH, monthUsage } from './usage'
import { supportTicketAdminRoutes } from '../support-tickets/admin'
import { xBotAdminRoutes } from '../x-bot/routes'

import type { AccountOrder, AccountSort } from './accounts'
import type { AdminVars } from '@/routes/admin/auth'
import type { Hono } from 'hono'

const AUDIT_PAGE = 50
const AUDIT_PAGE_MAX = 200

function pageSize(raw: string | undefined): number {
  const value = Number(raw ?? AUDIT_PAGE)

  if (!Number.isInteger(value) || value < 1) throw new AppError(400, 'bad_request', 'Invalid limit')

  return Math.min(value, AUDIT_PAGE_MAX)
}

function choice<T extends string>(raw: string | undefined, allowed: readonly T[], name: string) {
  if (raw === undefined) return undefined
  if (!(allowed as readonly string[]).includes(raw))
    throw new AppError(400, 'bad_request', `Invalid ${name}`)

  return raw as T
}

/**
 * The management panel's routes under `/admin`, behind the admin team check, and the record of
 * every admin route opened. Registered right after that check, so the record wraps every route.
 * Read-only figures: counts and sums, people by internal id, never what anyone wrote.
 */
export function registerMexericaAdminRoutes(admin: Hono<{ Variables: AdminVars }>) {
  admin.use('*', recordAdminAccess)
  admin.get('/mexerica/summary', async (c) => c.json(await adminSummary()))
  admin.get('/mexerica/usage', async (c) => {
    const month = c.req.query('month') ?? usageMonth(new Date())

    if (!MONTH.test(month)) throw new AppError(400, 'bad_request', 'Invalid month')

    return c.json(await monthUsage(month))
  })
  admin.get('/mexerica/metering', async (c) => {
    const month = c.req.query('month') ?? usageMonth(new Date())

    if (!MONTH.test(month)) throw new AppError(400, 'bad_request', 'Invalid month')

    return c.json(await meteringReport(month))
  })
  admin.get('/mexerica/accounts', async (c) =>
    c.json(
      await listAccounts({
        q: c.req.query('q'),
        sort: choice<AccountSort>(c.req.query('sort'), ACCOUNT_SORTS, 'sort'),
        order: choice<AccountOrder>(c.req.query('order'), ['asc', 'desc'], 'order'),
        limit: c.req.query('limit') ? pageSize(c.req.query('limit')) : undefined,
        cursor: c.req.query('cursor'),
      }),
    ),
  )
  admin.get('/mexerica/audit', async (c) =>
    c.json({
      entries: await listAdminAudit(pageSize(c.req.query('limit')), c.req.query('before')),
    }),
  )
  admin.route('/', supportTicketAdminRoutes())
  admin.route('/', xBotAdminRoutes())
}
