// The two calls a stock machine makes, both outbound from it. Nothing here sends it work: the
// answer says only how the server judged the report. Not mounted yet: the server has no
// management action that issues codes and no route for it to be reached by.

import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'

import { AppError } from '@/lib/errors'

import { SIGNAL_INTERVAL_SECONDS, enrollSchema } from './contract'
import { redeemEnrollment } from './enrollment'
import { acceptSignal } from './signal'

import type { Context } from 'hono'

export type CloudAgentDeps = {
  /** The address the server itself sees, behind its trusted proxy; never a sent value. */
  observedAddress: (c: Context) => string | undefined
  now?: () => Date
}

export function createCloudAgentRoutes({
  observedAddress,
  now = () => new Date(),
}: CloudAgentDeps) {
  const app = new Hono()

  app.use('*', bodyLimit({ maxSize: 4096 }))
  app.post('/enroll', async (c) => {
    const input = enrollSchema.safeParse(await c.req.json().catch(() => null))

    if (!input.success) throw new AppError(400, 'bad_enrollment', 'Send a code and a public key')
    const enrolled = await redeemEnrollment(input.data, now())

    if (!enrolled) throw new AppError(401, 'code_unusable', 'The code is wrong, used or expired')

    return c.json(enrolled)
  })
  app.post('/signal', async (c) => {
    const signed = {
      publicKey: c.req.header('x-mexerica-machine-key') ?? '',
      signature: c.req.header('x-mexerica-signature') ?? '',
      body: await c.req.text(),
    }
    const judged = await acceptSignal(signed, observedAddress(c), now())

    return c.json({ ...judged, intervalSeconds: SIGNAL_INTERVAL_SECONDS })
  })

  return app
}
