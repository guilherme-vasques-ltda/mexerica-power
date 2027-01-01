// What a management operator may do with the stock, by the management area's own roles and
// access record. Every change is recorded before it runs, and does not run if it cannot be.

import { AppError } from '@/lib/errors'

import { agentMachines } from '../cloud-agent/store'
import { recordGestaoEntry } from '../gestao/audit'

import { hasReentryWipe } from './reentry-proof'
import { registerMachine } from './machines'
import { SIGNAL_MAX_AGE_MS, stockMachines, stockOrders } from './store'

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
  const machine = await stockMachines().findOne({ _id: machineId })

  if (!machine) throw new AppError(404, 'not_found', 'Machine not found')
  const verifyReentry = change.verified === true && machine.reentryRequired

  if (verifyReentry) {
    if (!hasReentryWipe(machine))
      throw new AppError(409, 'isolation_unproven', 'Confirm the wipe before checking this machine')
    if (
      !(await agentMachines().findOne({
        _id: machineId,
        generation: machine.generation,
        publicKey: { $exists: true },
      }))
    )
      throw new AppError(409, 'install_not_enrolled', 'Enroll this install before checking it')
    if (
      !machine.healthy ||
      !machine.lastSignalAt ||
      machine.lastSignalAt.getTime() < now.getTime() - SIGNAL_MAX_AGE_MS
    )
      throw new AppError(409, 'install_not_healthy', 'Wait for a healthy signal from this install')
  }
  const result = await stockMachines().updateOne(
    {
      _id: machineId,
      generation: machine.generation,
      ...(verifyReentry
        ? {
            reentryRequired: true,
            'reentryIsolation.machineId': machineId,
            'reentryIsolation.generation': machine.reentryGeneration,
          }
        : {}),
    },
    {
      $set: change,
      ...(verifyReentry ? { $unset: { reentryRequired: '', reentryGeneration: '' } } : {}),
    },
  )

  if (!result.matchedCount) throw new AppError(409, 'machine_changed', 'Machine changed meanwhile')
}

export async function listStock(operator: Operator, now = new Date()) {
  await admit(operator, 'stock.read', now)
  const [machines, orders] = await Promise.all([
    stockMachines().find().sort({ createdAt: 1 }).limit(500).toArray(),
    stockOrders()
      .find({ status: { $ne: 'closed' } })
      .sort({ createdAt: 1 })
      .limit(500)
      .toArray(),
  ])

  return { machines, orders }
}
