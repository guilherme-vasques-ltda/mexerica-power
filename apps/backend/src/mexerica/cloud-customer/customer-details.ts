import { deviceAccess } from '@/lib/agent/devices/box-access'
import { listTeamBoxes } from '@/lib/agent/devices/store'

import { cloudCheckouts } from '../cloud-checkout/store'
import { ordersInPurchase, purchaseIdOf, teamOrder } from '../cloud-stock/orders'

import { waitingForCloudMachine } from './notify-me'

import type { StockQuote } from '../cloud-stock/commerce'

type Viewer = { teamId: string; userId: string; isAdministrator: boolean }

function boughtPlan(quote: StockQuote, isAdministrator: boolean) {
  const { audience, people, interval, units = 1, currency, amountMinor } = quote

  if (!audience || !people) return null

  return {
    audience,
    people,
    interval,
    units,
    ...(isAdministrator ? { currency: currency.toUpperCase(), amountMinor } : {}),
  }
}

/** The delivered computers this person may open; the others stay out, as in their device list. */
async function ownComputers(purchaseId: string, { teamId, userId }: Viewer) {
  const delivered = new Set(
    (await ordersInPurchase(purchaseId))
      .filter(({ status }) => status === 'linked')
      .map(({ deviceId }) => deviceId),
  )

  if (!delivered.size) return []

  return (await listTeamBoxes(teamId))
    .filter((device) => delivered.has(device.deviceId) && deviceAccess(device, userId, teamId))
    .map(({ deviceId }) => ({ deviceId }))
}

async function latestRefund(teamId: string) {
  const sale = await cloudCheckouts().findOne(
    { teamId },
    { sort: { createdAt: -1 }, projection: { refundRequestedAt: 1, refundedAt: 1 } },
  )

  if (sale?.refundedAt) return { status: 'refunded' as const, at: sale.refundedAt.toISOString() }
  if (sale?.refundRequestedAt)
    return { status: 'requested' as const, at: sale.refundRequestedAt.toISOString() }

  return null
}

/** What the screen shows beside the state. Each field is absent when there is nothing to show. */
export async function customerDetails(viewer: Viewer) {
  const { teamId, userId, isAdministrator } = viewer
  const order = await teamOrder(teamId)
  const [computers, refund, notifyMe] = await Promise.all([
    order ? ownComputers(purchaseIdOf(order), viewer) : [],
    isAdministrator ? latestRefund(teamId) : null,
    isAdministrator && !order ? waitingForCloudMachine(teamId, userId) : false,
  ])
  const plan = order && boughtPlan(order.quote, isAdministrator)

  return {
    ...(plan ? { plan } : {}),
    ...(computers.length ? { computers } : {}),
    ...(refund ? { refund } : {}),
    ...(notifyMe ? { notifyMe } : {}),
  }
}
