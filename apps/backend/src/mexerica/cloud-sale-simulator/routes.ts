import { Hono } from 'hono'

import { AppError } from '@/lib/errors'

import { readSimulatorMarket, setSimulatorBillingCountry } from './market'
import { SIMULATOR_BILLING_COUNTRIES } from './offer'

import type { CloudSaleSimulator, SimulatedAction, SimulatorDelivery } from './types'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { MiddlewareHandler } from 'hono'

type TeamEnv = { Variables: TeamAuthVariables }

const actions: SimulatedAction[] = [
  'approve',
  'refuse',
  'expire',
  'refund',
  'renew',
  'cancel',
  'late',
  'pause',
  'incomplete',
]
const deliveries: SimulatorDelivery[] = ['once', 'twice', 'out_of_order']
const escape = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')

function page(token: string, state: string, payment: string) {
  const path = `/cloud-sale-simulator/checkout/${encodeURIComponent(token)}`
  const controls = actions
    .map((action) => `<button name="action" value="${action}">${action}</button>`)
    .join(' ')

  return `<!doctype html><html><head><meta charset="utf-8"><title>Simulated checkout</title></head>
    <body><main><h1>Test payment</h1><p>State: ${escape(state)}</p><p>Latest invoice: ${escape(payment)}</p>
    <form method="post" action="${path}/action">${controls}
    <label>Event delivery <select name="delivery"><option value="once">Once</option>
    <option value="twice">Twice</option><option value="out_of_order">Out of order</option></select></label>
    </form></main></body></html>`
}

export function createCloudSaleSimulatorRoutes(simulator: CloudSaleSimulator) {
  const app = new Hono()

  app.get('/checkout/:token', async (c) => {
    const record = await simulator.checkoutByToken(c.req.param('token'))
    const latest = record?.simulated?.invoices.at(-1)

    if (!record?.simulated || !latest) throw new AppError(404, 'not_found', 'Not found')
    c.header('Cache-Control', 'private, no-store')

    return c.html(page(c.req.param('token'), record.simulated.state, latest.payment))
  })

  app.post('/checkout/:token/action', async (c) => {
    const token = c.req.param('token')
    const body = await c.req.parseBody()
    const action = body.action
    const delivery = body.delivery ?? 'once'

    if (typeof action !== 'string' || !actions.includes(action as SimulatedAction))
      throw new AppError(400, 'invalid_action', 'Unknown simulation action')
    if (typeof delivery !== 'string' || !deliveries.includes(delivery as SimulatorDelivery))
      throw new AppError(400, 'invalid_delivery', 'Unknown event delivery mode')

    await simulator.act(token, action as SimulatedAction, delivery as SimulatorDelivery)

    return c.redirect(`/cloud-sale-simulator/checkout/${encodeURIComponent(token)}`, 303)
  })

  return app
}

function offerPage(teamId: string, billingCountry: string) {
  const options = SIMULATOR_BILLING_COUNTRIES.map(
    (country) =>
      `<option value="${country}"${country === billingCountry ? ' selected' : ''}>${country}</option>`,
  ).join('')
  const action = `/teams/${encodeURIComponent(teamId)}/mexerica-cloud-simulator/market`

  return `<!doctype html><html><head><meta charset="utf-8"><title>Test offer</title></head>
    <body><main><h1>Test offer</h1><p>This offer is provided by the simulator only.</p>
    <form method="post" action="${action}"><label>Billing country
    <select name="billingCountry" required>${options}</select></label>
    <button type="submit">Save test market</button></form></main></body></html>`
}

export function createCloudSaleSimulatorTeamRoutes(adminGate: MiddlewareHandler<TeamEnv>) {
  const app = new Hono<TeamEnv>()

  app.get('/', adminGate, async (c) => {
    const teamId = c.get('team')?.id

    if (!teamId || !c.get('sessionId') || c.get('agentRun') || c.get('cliToken'))
      throw new AppError(404, 'not_found', 'Not found')
    const saved = await readSimulatorMarket(teamId)

    c.header('Cache-Control', 'private, no-store')

    return c.html(offerPage(teamId, saved?.billingCountry ?? ''))
  })

  app.post('/market', adminGate, async (c) => {
    const teamId = c.get('team')?.id

    if (!teamId || !c.get('sessionId') || c.get('agentRun') || c.get('cliToken'))
      throw new AppError(404, 'not_found', 'Not found')
    const body = await c.req.parseBody()
    const billingCountry = body.billingCountry

    if (
      typeof billingCountry !== 'string' ||
      !SIMULATOR_BILLING_COUNTRIES.includes(
        billingCountry as (typeof SIMULATOR_BILLING_COUNTRIES)[number],
      )
    )
      throw new AppError(400, 'invalid_market', 'Unknown test billing country')

    await setSimulatorBillingCountry(teamId, billingCountry)

    return c.redirect(`/teams/${encodeURIComponent(teamId)}/mexerica-cloud-simulator`, 303)
  })

  return app
}
