import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'

import { receiveSaleEvent } from '../cloud-checkout/events'

import type { SalePorts } from '../cloud-checkout/ports'

/** The billing service's signed notices. One only names the purchase to read again. */
export function createCloudSaleEventRoutes(ports: SalePorts) {
  const app = new Hono()

  app.post('/events', bodyLimit({ maxSize: 4096 }), async (c) => {
    await receiveSaleEvent(
      'stripe',
      await c.req.text(),
      c.req.header('X-Mexerica-Signature') ?? '',
      ports,
    )

    return c.json({ received: true })
  })

  return app
}
