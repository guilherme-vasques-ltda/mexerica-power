// The machine stock and its orders, for the owner's role only. The rules are the stock's own
// (`../cloud-stock`, and `../cloud-checkout` for what the sale confirmed): here only what the panel may see is picked, field by field, so nothing about
// the buying team or person leaves, and what the panel sends is checked before it goes in.
import { AppError } from '@/lib/errors'

import { machineAddress, machinesWithAddresses } from '../cloud-agent/address'
import { saleSummaries } from '../cloud-checkout/summary'
import { eligibleMachines } from '../cloud-stock/machines'
import { addStockMachine, listStock, setStockMachine } from '../cloud-stock/operator'
import { stockMachines } from '../cloud-stock/store'

import { enrollOperations } from './stock-enroll'
import { reclaimOperations } from './stock-reclaim'
import { STOCK_PAGE, stockView } from './stock-view'

import type { MachinePlace, MachineTerms } from '../cloud-stock/store'
import type { Operation, OperationResult } from './operations'
import type { EnrollDeps } from './stock-enroll'
import type { ReclaimDeps } from './stock-reclaim'

export { STALLED_RESERVATION_MS, stockView } from './stock-view'

/** Slugs and contract references only: no dot, colon, space or at sign, so no address fits. */
const PROVIDER = /^[a-z0-9][a-z0-9-]{1,39}$/
const PROVIDER_REF = /^[A-Za-z0-9][A-Za-z0-9_-]{2,63}$/
const REGION = /^[a-z]{2}(?:-[a-z0-9]{1,16})?$/
const MACHINE_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

const BAD = (code: string): OperationResult => ({ status: 400, body: { error: { code } } })

function termsFrom(body: Record<string, unknown>): MachineTerms | null | undefined {
  const fields = ['costMinor', 'currency', 'paidUntil'] as const
  const present = fields.filter((field) => Object.hasOwn(body, field))

  if (!present.length) return undefined
  if (
    present.length !== fields.length ||
    !Number.isSafeInteger(body.costMinor) ||
    (body.costMinor as number) <= 0 ||
    !['brl', 'usd', 'eur'].includes(body.currency as string) ||
    typeof body.paidUntil !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(body.paidUntil)
  )
    return null
  const paidUntil = new Date(`${body.paidUntil}T00:00:00.000Z`)

  if (Number.isNaN(paidUntil.getTime()) || paidUntil.toISOString().slice(0, 10) !== body.paidUntil)
    return null

  return {
    costMinor: body.costMinor as number,
    currency: body.currency as MachineTerms['currency'],
    paidUntil,
  }
}

function placeFrom(value: unknown): MachinePlace | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const place = value as Record<string, unknown>

  if (
    Object.keys(place).length !== 2 ||
    typeof place.city !== 'string' ||
    typeof place.country !== 'string'
  )
    return null
  const city = place.city.trim()
  const country = place.country.trim()

  if (!city || !country || city.length + country.length > 60) return null

  return { city, country }
}

const eligibleIds = async (now: Date) =>
  new Set(
    (
      await stockMachines()
        .find(eligibleMachines(now), { projection: { _id: 1 } })
        .toArray()
    ).map((machine) => machine._id),
  )

export type StockDeps = EnrollDeps &
  ReclaimDeps & {
    list?: typeof listStock
    sales?: typeof saleSummaries
    eligible?: typeof eligibleIds
    addresses?: typeof machinesWithAddresses
    address?: typeof machineAddress
    add?: typeof addStockMachine
    set?: typeof setStockMachine
  }

export function stockOperations(deps: StockDeps = {}): Record<string, Operation> {
  const list = deps.list ?? listStock
  const sales = deps.sales ?? saleSummaries
  const eligible = deps.eligible ?? eligibleIds
  const addresses = deps.addresses ?? machinesWithAddresses
  const address = deps.address ?? machineAddress
  const add = deps.add ?? addStockMachine
  const set = deps.set ?? setStockMachine
  const machineId = (value: unknown) =>
    typeof value === 'string' && MACHINE_ID.test(value) ? value : null

  return {
    ...enrollOperations(deps),
    ...reclaimOperations(deps),
    'GET /v1/stock': {
      action: 'stock.list',
      capability: 'stock.read',
      limit: 'read',
      run: async ({ decision, now }) => {
        const { id, role } = decision.operator
        // The stock refuses any other role before the sale is read.
        const stock = await list({ id, role }, now)
        const ids = stock.machines.map((machine) => machine._id)
        const [saleRows, available, withAddress] = await Promise.all([
          sales(STOCK_PAGE),
          eligible(now),
          addresses(ids),
        ])
        const view = stockView(stock, saleRows, available, now, withAddress)

        // Whether the panel may offer an install code.
        return { body: { ...view, enrollment: Boolean(deps.confirmEnrollment) } }
      },
    },
    'POST /v1/stock/address': {
      action: 'stock.address.read',
      capability: 'stock.write',
      limit: 'read',
      recordFirst: true,
      target: (body) => {
        const id = machineId(body.id)

        return id ? { kind: 'machine', id } : undefined
      },
      run: async ({ body }) => {
        const id = machineId(body.id)

        if (!id) return BAD('invalid_id')
        const observed = await address(id)

        return observed
          ? { body: { id, address: observed } }
          : { status: 404, body: { error: { code: 'address_unavailable' } } }
      },
    },
    'POST /v1/stock/add': {
      action: 'stock.add',
      capability: 'stock.write',
      limit: 'read',
      recordFirst: true,
      run: async ({ decision, body, now }) => {
        const { provider, providerRef, region } = body
        const terms = termsFrom(body)
        const hasPlace = Object.hasOwn(body, 'place')
        const place = hasPlace ? placeFrom(body.place) : undefined
        const { id, role } = decision.operator

        if (typeof provider !== 'string' || !PROVIDER.test(provider)) return BAD('invalid_provider')
        if (typeof providerRef !== 'string' || !PROVIDER_REF.test(providerRef))
          return BAD('invalid_reference')
        if (typeof region !== 'string' || !REGION.test(region)) return BAD('invalid_region')
        if (terms === null) return BAD('invalid_terms')
        if (hasPlace && !place) return BAD('invalid_place')

        return {
          body: {
            id: await add(
              { id, role },
              {
                provider,
                providerRef,
                region,
                ...(terms ? { terms } : {}),
                ...(place ? { place } : {}),
              },
              now,
            ),
          },
        }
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
        const terms = termsFrom(body)
        const hasPlace = Object.hasOwn(body, 'place')
        const place = hasPlace ? placeFrom(body.place) : undefined
        const { id, role } = decision.operator
        const flags = [verified, blocked].filter((flag) => flag !== undefined)

        if (!target) return BAD('invalid_id')
        if (terms === null) return BAD('invalid_terms')
        if (hasPlace && !place) return BAD('invalid_place')
        if (
          (!flags.length && terms === undefined && !hasPlace) ||
          flags.some((flag) => typeof flag !== 'boolean')
        )
          return BAD('invalid_change')
        try {
          await set(
            { id, role },
            target,
            {
              ...(typeof verified === 'boolean' ? { verified } : {}),
              ...(typeof blocked === 'boolean' ? { blocked } : {}),
              ...(terms ? { terms } : {}),
              ...(place ? { place } : {}),
            },
            now,
          )
        } catch (error) {
          if (error instanceof AppError && error.status === 404) return BAD('unknown_machine')
          if (error instanceof AppError && error.status === 409)
            return { status: 409, body: { error: { code: error.code } } }
          throw error
        }

        return { body: { id: target } }
      },
    },
  }
}
