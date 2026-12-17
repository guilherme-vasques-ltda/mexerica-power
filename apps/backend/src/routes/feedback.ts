// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'

import { feedbackRequestSchema } from '@/lib/api/feedback'
import { consumeFeedbackRateLimit, notifyFeedbackCreated, saveFeedbackReport } from '@/lib/feedback'
import { clientIp } from '@/lib/request-origin'
import { zv } from '@/lib/validate'
import { requireAuth } from '@/middleware/auth/core'
import { requireSignedInPerson } from '@/mexerica/support-tickets/session'

import type { FeedbackRateLimitResult, FeedbackReport } from '@/lib/feedback'
import type { MiddlewareHandler } from 'hono'

type Dependencies = {
  consume(clientIp: string): Promise<FeedbackRateLimitResult>
  save(report: FeedbackReport, ip: string): Promise<{ id: string }>
  /** Mexerica: only a person signed in to the app reports here, never an anonymous caller. */
  auth?: MiddlewareHandler
}

/** Mexerica: signed in, and from the app itself. */
const signedInApp: MiddlewareHandler = (c, next) =>
  requireAuth(c, () => requireSignedInPerson(c, next).then(() => undefined))

// A person signed in to the app can report a bug or request a feature (Mexerica: no longer
// public). Contract lives in lib/api/feedback.ts (/openapi.json).
export function createFeedbackRoutes(dependencies: Dependencies) {
  const routes = new Hono()

  routes.post(
    '/',
    dependencies.auth ?? signedInApp,
    zv('json', feedbackRequestSchema),
    async (c) => {
      const ip = clientIp(c) ?? 'unknown'
      const result = await dependencies.consume(ip)

      if (result === 'limited') return c.json({ error: 'rate_limited' }, 429)
      if (result === 'unavailable') return c.json({ error: 'limiter_unavailable' }, 503)

      const saved = await dependencies.save(c.req.valid('json'), ip)

      await notifyFeedbackCreated(saved.id)

      return c.json(saved)
    },
  )

  return routes
}

export const feedbackRoutes = createFeedbackRoutes({
  consume: consumeFeedbackRateLimit,
  save: saveFeedbackReport,
})
