import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { meteringReport } from '@/mexerica/metering/report'
import { usageMonth } from '@/mexerica/transcription/store'

import { listAdminAudit, recordAdminEntry } from './audit'
import { adminSummary } from './metrics'
import { MONTH, monthUsage } from './usage'

import type { AdminVars } from '@/routes/admin/auth'
import type { Hono, MiddlewareHandler } from 'hono'

const AUDIT_PAGE = 50
const MAX_PATH = 300
/** The check the panel makes before it shows itself; it reads no data. */
const UNRECORDED = /^(?:\/admin)?\/session$/
const AUDIT_PAGE_MAX = 200

function pageSize(raw: string | undefined): number {
  const value = Number(raw ?? AUDIT_PAGE)

  if (!Number.isInteger(value) || value < 1) throw new AppError(400, 'bad_request', 'Invalid limit')

  return Math.min(value, AUDIT_PAGE_MAX)
}

/**
 * Keeps who opened which admin route and when, after the admin check let them in. Only the
 * method, the path and the answer's status are kept: never the query, the body or the answer.
 */
export const recordAdminAccess: MiddlewareHandler<{ Variables: AdminVars }> = async (c, next) => {
  await next()
  const adminUserId = c.get('adminUserId')
  const { method, path } = c.req

  if (!adminUserId || method === 'OPTIONS' || method === 'HEAD' || UNRECORDED.test(path)) return
  try {
    await recordAdminEntry({
      adminUserId,
      method,
      path: path.slice(0, MAX_PATH),
      status: c.res.status,
      at: new Date(),
    })
  } catch (error) {
    logError('mexerica.admin_audit.write_failed', error)
  }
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
  admin.get('/mexerica/audit', async (c) =>
    c.json({
      entries: await listAdminAudit(pageSize(c.req.query('limit')), c.req.query('before')),
    }),
  )
}
