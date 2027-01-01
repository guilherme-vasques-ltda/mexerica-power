// Registering and checking machines, and what their agents report. Eligibility is decided here
// only, and both the offer and the reservation ask it.

import { randomUUID } from 'node:crypto'

import { withTransaction } from '@/lib/db'

import { agentMachines } from '../cloud-agent/store'
import {
  EXPIRING_WITHIN_MS,
  SIGNAL_MAX_AGE_MS,
  STOCK_OFFER,
  ensureStockIndexes,
  stockMachines,
} from './store'

import type { MachineSize, StockMachine } from './store'
import type { ClientSession, Filter } from 'mongodb'

export async function registerMachine(
  input: Pick<StockMachine, 'provider' | 'providerRef' | 'region' | 'place' | 'terms'>,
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
        ...(input.place ? { place: input.place } : {}),
        ...(input.terms ? { terms: input.terms } : {}),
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
  const rotate = async (tx: ClientSession) => {
    const renewed = await stockMachines().findOneAndUpdate(
      { _id: machineId, generation: expectedGeneration },
      {
        $inc: { generation: 1 },
        $set: { verified: false, healthy: false, renewedAt: now },
        $unset: { size: '', lastSignalAt: '' },
      },
      { returnDocument: 'after', session: tx },
    )

    if (renewed)
      await agentMachines().updateOne(
        { _id: machineId },
        {
          $unset: {
            encryptedAddress: '',
            publicKey: '',
            egressHash: '',
            codeHash: '',
            codeExpiresAt: '',
          },
        },
        { session: tx },
      )

    return renewed?.generation ?? null
  }

  if (session) return rotate(session)
  let generation: number | null = null

  await withTransaction(async (tx) => {
    generation = await rotate(tx)
  })

  return generation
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

/** Health and offer fit, without the rule that only unowned machines may be sold. */
export const healthyMachine = (now: Date): Filter<StockMachine> => ({
  region: STOCK_OFFER.region,
  verified: true,
  blocked: false,
  'size.vcpus': { $gte: STOCK_OFFER.vcpus },
  'size.memoryGb': { $gte: STOCK_OFFER.memoryGb },
  'size.diskGb': { $gte: STOCK_OFFER.diskGb },
  healthy: true,
  lastSignalAt: { $gte: new Date(now.getTime() - SIGNAL_MAX_AGE_MS) },
})

/** A healthy machine that is still free and covered beyond the near-term cutoff. */
export const eligibleMachines = (now: Date): Filter<StockMachine> => ({
  ...healthyMachine(now),
  orderId: { $exists: false },
  $or: [
    { 'terms.paidUntil': { $exists: false } },
    {
      'terms.paidUntil': {
        $gte: new Date(
          Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) + EXPIRING_WITHIN_MS,
        ),
      },
    },
  ],
})

/** Yes or no only: a buyer is never told how many there are. */
export async function offerAvailable(now: Date, units = 1): Promise<boolean> {
  if (!Number.isSafeInteger(units) || units < 1 || units > 20) return false

  return (
    (
      await stockMachines()
        .find(eligibleMachines(now), { projection: { _id: 1 } })
        .limit(units)
        .toArray()
    ).length === units
  )
}
