// Calendly posts booking notices to /mexerica-calendly-hooks/<opaque id>, with no session: the
// signature with the account's own key is what lets one in. The person's computer reads the
// notices it has not shown yet at /mexerica-calendly/notices.
import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'
import { requireAuth } from '@/middleware/auth/core'

import { calendlyAvailable, requireCalendly } from './availability'
import { markNoticesSeen, sendPhoneNotice, unseenNotices } from './notice-views'
import { MAX_HOOK_BODY_BYTES, receiveHook } from './notices'
import { personOnly } from './routes'

import type { NoticeSender } from './notices'
import type { MiddlewareHandler } from 'hono'
import type { AuthVariables } from '@/lib/identity/request-variables'

const tooLarge = () => new AppError(413, 'payload_too_large', 'Request body is too large')

export function createCalendlyHookRoutes(send: NoticeSender = sendPhoneNotice) {
  const app = new Hono()

  app.post('/:hookId', async (c) => {
    // Off here, Calendly retries and later stops; the sweep makes a new subscription once on.
    if (!calendlyAvailable()) return c.json({ ok: false }, 404)
    if (Number(c.req.header('content-length') ?? 0) > MAX_HOOK_BODY_BYTES) throw tooLarge()
    const receipt = await receiveHook(
      c.req.param('hookId'),
      c.req.header('calendly-webhook-signature') ?? '',
      await c.req.text(),
      send,
    )

    if (receipt.status === 413) throw tooLarge()
    if (receipt.status === 401) {
      throw new AppError(401, 'invalid_signature', 'Signature missing, incorrect or stale')
    }
    if (receipt.status === 410) return c.body(null, 410)

    return c.json({ ok: true })
  })

  return app
}

const seenBody = z.object({ ids: z.array(z.string().max(24)).min(1).max(50) }).strict()

/** `auth` stands in for the sign-in check in tests. */
export function createCalendlyNoticeRoutes(auth: MiddlewareHandler = requireAuth) {
  const app = new Hono<{ Variables: AuthVariables }>()

  app.use('*', auth, personOnly, async (c, next) => {
    c.header('Cache-Control', 'no-store')
    requireCalendly()
    await next()
  })

  app.get('/notices', async (c) => c.json({ notices: await unseenNotices(c.get('userId')) }))

  app.post('/notices/seen', zv('json', seenBody), async (c) => {
    await markNoticesSeen(c.get('userId'), c.req.valid('json').ids)

    return c.body(null, 204)
  })

  return app
}

export const calendlyHookRoutes = createCalendlyHookRoutes()
export const calendlyNoticeRoutes = createCalendlyNoticeRoutes()
