// What a management operator may do with the stock, by the management area's own roles and
// access record. Every change is recorded before it runs, and does not run if it cannot be.

import { AppError } from '@/lib/errors'

import { recordGestaoEntry } from '../gestao/audit'

import { registerMachine } from './machines'
import { stockMachines, stockOrders } from './store'

import type { GestaoRole } from '../gestao/contract'
import type { MachinePlace, MachineTerms, StockMachine } from './store'

export type Operator = { id: string; role: GestaoRole }

/** Records the action and refuses every role but the owner's. */
export async function admit(operator: Operator, action: string, now: Date) {
  const allowed = operator.role === 'owner'

  await recordGestaoEntry({
    at: now,
    correlationId: crypto.randomUUID(),
    operatorId: operator.id,
    role: operator.role,
    action,
    outcome: allowed ? 'allowed' : 'refused',
    ...(allowed ? {} : { reason: 'capability' }),
  })
  if (!allowed) throw new AppError(403, 'forbidden', 'This role cannot use the machine stock')
}

export async function addStockMachine(
  operator: Operator,
  input: Pick<StockMachine, 'provider' | 'providerRef' | 'region'> & {
    place?: MachinePlace
    terms?: MachineTerms
  },
  now = new Date(),
): Promise<string> {
  await admit(operator, 'stock.machine.add', now)

  return registerMachine(input, now)
}

export async function setStockMachine(
  operator: Operator,
  machineId: string,
  change: Partial<Pick<StockMachine, 'verified' | 'blocked' | 'place' | 'terms'>>,
  now = new Date(),
): Promise<void> {
  await admit(operator, 'stock.machine.change', now)
  const result = await stockMachines().updateOne({ _id: machineId }, { $set: change })

  if (!result.matchedCount) throw new AppError(404, 'not_found', 'Machine not found')
}

export async function listStock(operator: Operator, now = new Date()) {
  await admit(operator, 'stock.read', now)
  const [machines, orders] = await Promise.all([
    stockMachines().find().sort({ createdAt: 1 }).limit(500).toArray(),
    stockOrders().find().sort({ createdAt: 1 }).limit(500).toArray(),
  ])

  return { machines, orders }
}
