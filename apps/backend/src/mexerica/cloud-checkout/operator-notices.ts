import { withTransaction } from '@/lib/db'

import { eligibleMachines } from '../cloud-stock/machines'
import { STOCK_LOW_STOCK_AT, stockMachines } from '../cloud-stock/store'

import { cloudOperatorNotices, cloudStockNoticeState } from './store'

import type { ClientSession } from 'mongodb'
import type { OperatorNoticeKind, SalePorts } from './ports'
import type { RetainedPaymentPort } from './ports'
import type { CloudStockNoticeState } from './store'

const STOCK_LEVEL_ID = 'stock-level'
const NOTICE_LEASE_MS = 60_000
const STOCK_SEVERITY = { normal: 0, low_stock: 1, out_of_stock: 2 } as const

const orderNoticeId = (orderId: string, eventKey: string) => `order:${orderId}:${eventKey}`

async function queueNotice(
  id: string,
  kind: OperatorNoticeKind,
  orderId: string | null,
  now: Date,
  session?: ClientSession,
) {
  await cloudOperatorNotices().updateOne(
    { _id: id },
    { $setOnInsert: { _id: id, kind, orderId, createdAt: now } },
    { upsert: true, ...(session ? { session } : {}) },
  )
}

async function releaseNotice(id: string, lease: Date, now: Date) {
  await cloudOperatorNotices().updateOne(
    { _id: id, sendingUntil: lease, sentAt: { $exists: false } },
    { $set: { retryAfter: new Date(now.getTime() + 1) }, $unset: { sendingUntil: '' } },
  )
}

async function markNoticeSent(id: string, lease: Date, now: Date) {
  await cloudOperatorNotices().updateOne(
    { _id: id, sendingUntil: lease, sentAt: { $exists: false } },
    { $set: { sentAt: now }, $unset: { sendingUntil: '', retryAfter: '' } },
  )
}

async function dispatchNotice(id: string, ports: Pick<SalePorts, 'notifyOperator'>, now: Date) {
  const lease = new Date(now.getTime() + NOTICE_LEASE_MS)
  const claim = await cloudOperatorNotices().findOneAndUpdate(
    {
      _id: id,
      kind: { $exists: true },
      sentAt: { $exists: false },
      $or: [{ sendingUntil: { $exists: false } }, { sendingUntil: { $lte: now } }],
      $and: [{ $or: [{ retryAfter: { $exists: false } }, { retryAfter: { $lte: now } }] }],
    },
    { $set: { sendingUntil: lease } },
    { returnDocument: 'after' },
  )

  if (!claim) return
  try {
    await ports.notifyOperator(claim.kind, claim.orderId)
    await markNoticeSent(id, lease, new Date())
  } catch {
    await releaseNotice(id, lease, now).catch(() => undefined)
  }
}

/** Written with the change that needs it, so a notice is never lost; the sale pass sends it. */
export const queueOrderNotice = (
  orderId: string,
  kind: OperatorNoticeKind,
  eventKey: string,
  now: Date,
  session: ClientSession,
) => queueNotice(orderNoticeId(orderId, eventKey), kind, orderId, now, session)

/** Lets the same event call a person again, should it come back after being settled. */
export const forgetOrderNotice = (orderId: string, eventKey: string, session: ClientSession) =>
  cloudOperatorNotices().deleteOne({ _id: orderNoticeId(orderId, eventKey) }, { session })

export async function notifyOnce(
  orderId: string,
  kind: OperatorNoticeKind,
  ports: RetainedPaymentPort,
  eventKey: string = kind,
  now = new Date(),
): Promise<void> {
  const id = orderNoticeId(orderId, eventKey)

  try {
    await queueNotice(id, kind, orderId, now)
    await dispatchNotice(id, ports, now)
  } catch {
    return
  }
}

export async function flushPendingOperatorNotices(ports: SalePorts, now: Date): Promise<void> {
  try {
    const pending = await cloudOperatorNotices()
      .find(
        {
          kind: { $exists: true },
          sentAt: { $exists: false },
          $or: [{ retryAfter: { $exists: false } }, { retryAfter: { $lte: now } }],
        },
        { projection: { _id: 1 } },
      )
      .sort({ createdAt: 1 })
      .limit(100)
      .toArray()

    await Promise.all(
      pending.map(({ _id }) => dispatchNotice(_id, ports, now).catch(() => undefined)),
    )
  } catch {
    return
  }
}

export async function notifyStockLevel(ports: SalePorts, now: Date): Promise<void> {
  try {
    const available = await stockMachines().countDocuments(eligibleMachines(now))
    const level: CloudStockNoticeState['level'] =
      available === 0 ? 'out_of_stock' : available <= STOCK_LOW_STOCK_AT ? 'low_stock' : 'normal'

    await withTransaction(async (session) => {
      let state = await cloudStockNoticeState().findOne({ _id: STOCK_LEVEL_ID }, { session })

      if (!state) {
        state = { _id: STOCK_LEVEL_ID, level: 'normal', revision: 0, updatedAt: now }
        await cloudStockNoticeState().insertOne(state, { session })
      }
      if (state.level === level) return

      const revision = state.revision + 1
      const changed = await cloudStockNoticeState().updateOne(
        { _id: STOCK_LEVEL_ID, level: state.level, revision: state.revision },
        { $set: { level, revision, updatedAt: now } },
        { session },
      )

      if (!changed.matchedCount) return
      if (level !== 'normal' && STOCK_SEVERITY[level] > STOCK_SEVERITY[state.level])
        await queueNotice(`stock:${String(revision)}`, level, null, now, session)
    })
  } catch {
    return
  }
}
