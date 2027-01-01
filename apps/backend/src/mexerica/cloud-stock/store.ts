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
  createdAt: Date
}

export type StockOrder = {
  _id: string
  teamId: string
  userId: string
  /** As offered to this buyer when reserving; never changed afterwards. */
  quote: StockQuote
  attemptKey: string
  machineId: string
  /** The install of the machine that was reserved. */
  generation: number
  status: 'reserved' | 'linked'
  /** The device the team sees once linked. */
  deviceId?: string
  createdAt: Date
  /** When the sale side means the reservation to lapse. Kept only: it never frees the machine. */
  expiresAt?: Date
  linkedAt?: Date
  /** The last renewal action applied to the linked computer, and whether its use is suspended. */
  access?: { revision: number; suspendedAt?: Date }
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

export const stockMachines = () => db().collection<StockMachine>(STOCK_MACHINES)
export const stockOrders = () => db().collection<StockOrder>(STOCK_ORDERS)

let indexes: Promise<unknown> | undefined

/** The unique indexes are what hold one order per team and per machine, so writes wait for them. */
export function ensureStockIndexes(): Promise<unknown> {
  indexes ??= Promise.all([
    stockMachines().createIndex({ provider: 1, providerRef: 1 }, { unique: true }),
    // One order per team, and one per machine. A released reservation is deleted, not kept here.
    stockOrders().createIndex({ teamId: 1 }, { unique: true }),
    stockOrders().createIndex({ machineId: 1 }, { unique: true }),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}
