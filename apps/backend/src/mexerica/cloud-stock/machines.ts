// Registering and checking machines, and what their agents report. Eligibility is decided here
// only, and both the offer and the reservation ask it.

import { randomUUID } from 'node:crypto'

import { SIGNAL_MAX_AGE_MS, STOCK_OFFER, ensureStockIndexes, stockMachines } from './store'

import type { MachineSize, StockMachine } from './store'
import type { ClientSession, Filter } from 'mongodb'

export async function registerMachine(
  input: Pick<StockMachine, 'provider' | 'providerRef' | 'region'>,
  now: Date,
): Promise<string> {
  const { provider, providerRef, region } = input

  await ensureStockIndexes()
  const found = await stockMachines().findOneAndUpdate(
    { provider, providerRef },
    {
      $setOnInsert: {
        _id: randomUUID(),
        region,
        generation: 1,
        verified: false,
        blocked: false,
        createdAt: now,
      },
    },
    { upsert: true, returnDocument: 'after' },
  )

  return found!._id
}

/**
 * A reinstall: the next generation starts unchecked and unseen. A block and an order stay, so a
 * held machine does not return to the stock. Null when another renewal got there first. The
 * caller decides who may ask.
 */
export async function renewGeneration(
  machineId: string,
  expectedGeneration: number,
  now: Date,
  session?: ClientSession,
): Promise<number | null> {
  const renewed = await stockMachines().findOneAndUpdate(
    { _id: machineId, generation: expectedGeneration },
    {
      $inc: { generation: 1 },
      $set: { verified: false, healthy: false, renewedAt: now },
      $unset: { size: '', lastSignalAt: '' },
    },
    { returnDocument: 'after', session },
  )

  return renewed?.generation ?? null
}

/** False when the report is from an unknown machine, an earlier install, or out of order. */
export async function receiveSignal(
  report: { machineId: string; generation: number; healthy: boolean; size: MachineSize },
  now: Date,
): Promise<boolean> {
  const result = await stockMachines().updateOne(
    {
      _id: report.machineId,
      generation: report.generation,
      $or: [{ lastSignalAt: { $exists: false } }, { lastSignalAt: { $lte: now } }],
    },
    { $set: { size: report.size, healthy: report.healthy, lastSignalAt: now } },
  )

  return result.matchedCount === 1
}

export const eligibleMachines = (now: Date): Filter<StockMachine> => ({
  region: STOCK_OFFER.region,
  verified: true,
  blocked: false,
  orderId: { $exists: false },
  'size.vcpus': { $gte: STOCK_OFFER.vcpus },
  'size.memoryGb': { $gte: STOCK_OFFER.memoryGb },
  'size.diskGb': { $gte: STOCK_OFFER.diskGb },
  healthy: true,
  lastSignalAt: { $gte: new Date(now.getTime() - SIGNAL_MAX_AGE_MS) },
})

/** Yes or no only: a buyer is never told how many there are. */
export async function offerAvailable(now: Date): Promise<boolean> {
  return Boolean(await stockMachines().findOne(eligibleMachines(now), { projection: { _id: 1 } }))
}
