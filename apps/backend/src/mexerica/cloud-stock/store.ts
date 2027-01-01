// Stock of prepared machines and the orders that hold them. A machine belongs to nobody until
// an order links it to a team; it is in stock only while no order holds it.

import { db } from '@/lib/db'

import type { StockQuote } from './commerce'

export const STOCK_MACHINES = 'mexerica_cloud_stock_machines'
export const STOCK_ORDERS = 'mexerica_cloud_stock_orders'

/** The one offer of this version, fixed on the server. */
export const STOCK_OFFER = {
  id: 'box-4x8-v1',
  region: 'eu',
  vcpus: 4,
  memoryGb: 8,
  diskGb: 80,
} as const

/** A machine that has not reported for this long is not offered. */
export const SIGNAL_MAX_AGE_MS = 90_000
/** New sales stop seven calendar days before the provider's paid-through date. */
export const EXPIRING_WITHIN_MS = 7 * 24 * 60 * 60_000
export const STOCK_LOW_STOCK_AT = 2

export type MachineSize = { vcpus: number; memoryGb: number; diskGb: number }
export type MachineTerms = {
  costMinor: number
  currency: 'brl' | 'usd' | 'eur'
  paidUntil: Date
}
export type MachinePlace = { city: string; country: string }

export type StockMachine = {
  _id: string
  /** Who it was bought from, and the operator's own unique reference there. Never a credential. */
  provider: string
  providerRef: string
  region: string
  place?: MachinePlace
  terms?: MachineTerms
  /** Changes on each reinstall; a report from an earlier install is ignored. */
  generation: number
  renewedAt?: Date
  verified: boolean
  blocked: boolean
  /** What its agent last measured and said about itself, and when. */
  size?: MachineSize
  healthy?: boolean
  lastSignalAt?: Date
  orderId?: string
  restoreId?: string
  reentryRequired?: boolean
  reentryGeneration?: number
  reentryIsolation?: ReentryIsolationProof
  createdAt: Date
}

export type StockOrder = {
  _id: string
  /** The first order's id groups every computer bought in one checkout. */
  purchaseId?: string
  /** Position in the purchase, starting at one. Missing on orders created before quantities. */
  unit?: number
  teamId: string
  userId: string
  /** As offered to this buyer when reserving; never changed afterwards. */
  quote: StockQuote
  attemptKey: string
  /** What the delivered computer is called, in the buyer's language. */
  computerName?: string
  machineId: string
  /** The install of the machine that was reserved. */
  generation: number
  status: 'reserved' | 'linked' | 'closed'
  /** Stops a delivery transaction from winning after a purchase refund was requested. */
  refundRequested?: boolean
  /** Stops a unit handed to a person from linking without review resolution. */
  deliveryPaused?: boolean
  /** Why this reserved unit is still waiting after its purchase was confirmed. */
  linkIssue?: string
  reclaimingAt?: Date
  closedAt?: Date
  /** When the current machine-unavailable episode began. */
  machineUnavailableAt?: Date
  /** The device the team sees once linked. */
  deviceId?: string
  createdAt: Date
  /** When the sale side means the reservation to lapse. Kept only: it never frees the machine. */
  expiresAt?: Date
  linkedAt?: Date
  /** The last renewal action applied to the linked computer, and whether its use is suspended. */
  access?: { revision: number; suspendedAt?: Date; operatorSuspendedAt?: Date }
  /** A move or reinstall under way: neither install is served while it is set. */
  relocation?: {
    target: { machineId: string; generation: number }
    restoreId: string
    startedAt: Date
    isolated?: IsolationProof
  }
  /** The install the last completed relocation left behind. */
  previous?: {
    machineId: string
    generation: number
    deviceId: string
    restoreId: string
    isolated: IsolationProof
  }
  completedRestoreIds?: string[]
}

/** A record of verified evidence that an install was stopped or cut off outside Mexerica. */
export type IsolationProof = {
  method: 'powered_off' | 'wiped' | 'network_isolated'
  /** The operator's own reference of that action, such as the provider's ticket. */
  reference: string
  operatorId: string
  at: Date
}

export type ReentryIsolationProof = {
  machineId: string
  generation: number
  method: 'wiped'
  reference: string
  operatorId: string
  at: Date
}

export const stockMachines = () => db().collection<StockMachine>(STOCK_MACHINES)
export const stockOrders = () => db().collection<StockOrder>(STOCK_ORDERS)

let indexes: Promise<unknown> | undefined

/** Backfills legacy rows and preserves one active order per team and machine alongside history. */
export async function migrateStockOrders(): Promise<void> {
  const orders = stockOrders()

  await Promise.all([
    orders.updateMany({ unit: { $exists: false } }, { $set: { unit: 1 } }),
    orders.updateMany({ purchaseId: { $exists: false } }, [{ $set: { purchaseId: '$_id' } }]),
    orders.updateMany({ 'quote.units': { $exists: false } }, { $set: { 'quote.units': 1 } }),
  ])
  await orders.createIndex({ teamId: 1, purchaseId: 1, unit: 1 }, { unique: true })

  const indexes = await orders.listIndexes().toArray()
  const legacy = indexes.filter(
    (index) =>
      index.unique === true &&
      !index.partialFilterExpression &&
      ((Object.keys(index.key).length === 1 && index.key.teamId === 1) ||
        (Object.keys(index.key).length === 2 && index.key.teamId === 1 && index.key.unit === 1)),
  )

  for (const index of legacy) {
    try {
      await orders.dropIndex(index.name)
    } catch (error) {
      if ((error as { code?: number }).code !== 27) throw error
    }
  }

  await orders.createIndex(
    { teamId: 1, unit: 1 },
    { unique: true, partialFilterExpression: { status: { $in: ['reserved', 'linked'] } } },
  )

  const oldMachineIndex = indexes.find(
    (index) =>
      index.unique === true &&
      !index.partialFilterExpression &&
      Object.keys(index.key).length === 1 &&
      index.key.machineId === 1,
  )

  if (oldMachineIndex) {
    try {
      await orders.dropIndex(oldMachineIndex.name)
    } catch (error) {
      if ((error as { code?: number }).code !== 27) throw error
    }
  }

  await orders.createIndex(
    { machineId: 1 },
    { unique: true, partialFilterExpression: { status: { $in: ['reserved', 'linked'] } } },
  )
}

/** Index creation also upgrades the old one-order-per-team records and index. */
export function ensureStockIndexes(): Promise<unknown> {
  indexes ??= Promise.all([
    stockMachines().createIndex({ provider: 1, providerRef: 1 }, { unique: true }),
    stockOrders().createIndex({ machineId: 1, generation: 1 }, { unique: true }),
  ])
    .then(migrateStockOrders)
    .catch((error: unknown) => {
      indexes = undefined
      throw error
    })

  return indexes
}
