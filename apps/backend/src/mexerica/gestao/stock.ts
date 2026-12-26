// The machine stock and its orders, for the owner's role only. The rules are the stock's own
// (`../cloud-stock`): here only what the panel may see is picked, field by field, so nothing about
// the buying team or person leaves, and what the panel sends is checked before it goes in.
import { AppError } from '@/lib/errors'

import { eligibleMachines } from '../cloud-stock/machines'
import { addStockMachine, listStock, setStockMachine } from '../cloud-stock/operator'
import { SIGNAL_MAX_AGE_MS, STOCK_OFFER, stockMachines } from '../cloud-stock/store'

import type { StockMachine, StockOrder } from '../cloud-stock/store'
import type { Operation, OperationResult } from './operations'

/** A reservation older than this and still not linked is shown as stuck. */
export const STALLED_RESERVATION_MS = 30 * 60_000
/** How many of each the stock hands over at once. */
const PAGE = 500

/** Slugs and contract references only: no dot, colon, space or at sign, so no address fits. */
const PROVIDER = /^[a-z0-9][a-z0-9-]{1,39}$/
const PROVIDER_REF = /^[A-Za-z0-9][A-Za-z0-9_-]{2,63}$/
const REGION = /^[a-z]{2}(?:-[a-z0-9]{1,16})?$/
const MACHINE_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

const BAD = (code: string): OperationResult => ({ status: 400, body: { error: { code } } })

const signalOf = (machine: StockMachine, now: Date) =>
  !machine.lastSignalAt
    ? 'never'
    : now.getTime() - machine.lastSignalAt.getTime() > SIGNAL_MAX_AGE_MS
      ? 'stale'
      : 'recent'

/** One word for the row, the most pressing reason first. */
function stateOf(machine: StockMachine, order: StockOrder | undefined, free: boolean, now: Date) {
  if (machine.blocked) return 'blocked'
  if (order) return order.status
  if (free) return 'available'
  if (!machine.verified) return 'unverified'
  if (signalOf(machine, now) !== 'recent') return 'offline'
  if (!machine.healthy) return 'unhealthy'

  return 'unfit'
}

/** Why a reservation will not become a delivery by itself. */
function attentionOf(order: StockOrder, machine: StockMachine | undefined, now: Date) {
  if (order.status !== 'reserved') return null
  const ready =
    machine &&
    machine.generation === order.generation &&
    machine.verified &&
    !machine.blocked &&
    machine.healthy &&
    signalOf(machine, now) === 'recent'

  if (!ready) return 'machine'

  // The sale side's own deadline, when it gave one. It never frees the machine by itself.
  if (order.expiresAt) return order.expiresAt <= now ? 'expired' : null

  return now.getTime() - order.createdAt.getTime() > STALLED_RESERVATION_MS ? 'stalled' : null
}

export function stockView(
  stock: { machines: StockMachine[]; orders: StockOrder[] },
  eligible: ReadonlySet<string>,
  now: Date,
) {
  const orders = new Map(stock.orders.map((order) => [order.machineId, order]))
  const machines = new Map(stock.machines.map((machine) => [machine._id, machine]))

  return {
    generatedAt: now.toISOString(),
    offer: { ...STOCK_OFFER, vacancies: eligible.size },
    machines: stock.machines.map((machine) => ({
      id: machine._id,
      provider: machine.provider,
      providerRef: machine.providerRef,
      region: machine.region,
      generation: machine.generation,
      verified: machine.verified,
      blocked: machine.blocked,
      healthy: machine.healthy ?? null,
      signal: signalOf(machine, now),
      size: machine.size
        ? {
            vcpus: machine.size.vcpus,
            memoryGb: machine.size.memoryGb,
            diskGb: machine.size.diskGb,
          }
        : null,
      lastSignalAt: machine.lastSignalAt?.toISOString() ?? null,
      createdAt: machine.createdAt.toISOString(),
      state: stateOf(machine, orders.get(machine._id), eligible.has(machine._id), now),
    })),
    orders: stock.orders.map((order) => ({
      id: order._id,
      machineId: order.machineId,
      // Only which offer: the price and billing country of the quote are the buyer's.
      offerId: order.quote.offerId,
      status: order.status,
      createdAt: order.createdAt.toISOString(),
      expiresAt: order.expiresAt?.toISOString() ?? null,
      linkedAt: order.linkedAt?.toISOString() ?? null,
      // No order keeps whether it was paid, so the panel is told that nobody knows.
      payment: 'unknown' as const,
      attention: attentionOf(order, machines.get(order.machineId), now),
    })),
    truncated: stock.machines.length >= PAGE || stock.orders.length >= PAGE,
  }
}

const eligibleIds = async (now: Date) =>
  new Set(
    (
      await stockMachines()
        .find(eligibleMachines(now), { projection: { _id: 1 } })
        .toArray()
    ).map((machine) => machine._id),
  )

export type StockDeps = {
  list?: typeof listStock
  eligible?: typeof eligibleIds
  add?: typeof addStockMachine
  set?: typeof setStockMachine
}

export function stockOperations(deps: StockDeps = {}): Record<string, Operation> {
  const list = deps.list ?? listStock
  const eligible = deps.eligible ?? eligibleIds
  const add = deps.add ?? addStockMachine
  const set = deps.set ?? setStockMachine
  const machineId = (value: unknown) =>
    typeof value === 'string' && MACHINE_ID.test(value) ? value : null

  return {
    'GET /v1/stock': {
      action: 'stock.list',
      capability: 'stock.read',
      limit: 'read',
      run: async ({ decision, now }) => {
        const { id, role } = decision.operator

        return { body: stockView(await list({ id, role }, now), await eligible(now), now) }
      },
    },
    'POST /v1/stock/add': {
      action: 'stock.add',
      capability: 'stock.write',
      limit: 'read',
      recordFirst: true,
      run: async ({ decision, body, now }) => {
        const { provider, providerRef, region } = body
        const { id, role } = decision.operator

        if (typeof provider !== 'string' || !PROVIDER.test(provider)) return BAD('invalid_provider')
        if (typeof providerRef !== 'string' || !PROVIDER_REF.test(providerRef))
          return BAD('invalid_reference')
        if (typeof region !== 'string' || !REGION.test(region)) return BAD('invalid_region')

        return { body: { id: await add({ id, role }, { provider, providerRef, region }, now) } }
      },
    },
    'POST /v1/stock/change': {
      action: 'stock.change',
      capability: 'stock.write',
      limit: 'read',
      recordFirst: true,
      target: (body) => {
        const id = machineId(body.id)

        return id ? { kind: 'machine', id } : undefined
      },
      run: async ({ decision, body, now }) => {
        const target = machineId(body.id)
        const { verified, blocked } = body
        const { id, role } = decision.operator
        const flags = [verified, blocked].filter((flag) => flag !== undefined)

        if (!target) return BAD('invalid_id')
        if (!flags.length || flags.some((flag) => typeof flag !== 'boolean'))
          return BAD('invalid_change')
        try {
          await set(
            { id, role },
            target,
            {
              ...(typeof verified === 'boolean' ? { verified } : {}),
              ...(typeof blocked === 'boolean' ? { blocked } : {}),
            },
            now,
          )
        } catch (error) {
          if (error instanceof AppError && error.status === 404) return BAD('unknown_machine')
          throw error
        }

        return { body: { id: target } }
      },
    },
  }
}
