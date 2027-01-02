// The addresses each person's Agents read in text from outside, and the ones the person approved.
// The address itself is never stored, only its hash with the person's id.
import { createHash } from 'node:crypto'

import { db } from '@/lib/db'

import type { FoundAddress } from './addresses'
import type { Handing } from './handing'

export type ReadFrom = 'mail' | 'page' | 'file' | 'service'
export type DestinationDoc = {
  _id: string
  userId: string
  from: ReadFrom
  evidence?: { from: ReadFrom; expiresAt: Date }
  /** Names it was shown with, when it came alone in a field. */
  names: string[]
  /** It came alone in a field, as a sender or a guest does, not only inside a text. */
  field?: true
  /** It came from the person's own contacts. */
  contact?: true
  /** The Agents its owner approved it for, by the conversation each one is. */
  allowedFor?: string[]
  /** What the call that waits would do with it. */
  handing?: Handing
  /** The turn in which the person said no. */
  refusedIn?: string
  expiresAt?: Date
}

const KEPT_MS = 7 * 24 * 60 * 60 * 1000
const MAX_PER_READ = 500
const MAX_NAMES = 5

export const destinations = () => db().collection<DestinationDoc>('mexerica_outside_destinations')

export const setupDestinationIndexes = () =>
  destinations().createIndexes([
    { key: { expiresAt: 1 }, expireAfterSeconds: 0 },
    { key: { userId: 1 } },
  ])

export const eraseAccountDestinations = (userId: string) => destinations().deleteMany({ userId })

const idOf = (userId: string, address: string) =>
  createHash('sha256')
    .update(JSON.stringify([userId, address]))
    .digest('hex')

export async function rememberRead(
  userId: string,
  found: FoundAddress[],
  from: ReadFrom,
  contact: boolean,
  now = new Date(),
): Promise<void> {
  if (found.length === 0) return
  const expiresAt = new Date(now.getTime() + KEPT_MS)

  await destinations().bulkWrite(
    found.slice(0, MAX_PER_READ).map(({ address, names, field, guardOnly }) => ({
      updateOne: {
        filter: { _id: idOf(userId, address) },
        update: [
          {
            $set: {
              userId: { $literal: userId },
              from: { $ifNull: ['$from', from] },
              ...(guardOnly ? {} : { evidence: { $literal: { from, expiresAt } } }),
              names: {
                $slice: [
                  { $setUnion: [{ $ifNull: ['$names', []] }, { $literal: names }] },
                  MAX_NAMES,
                ],
              },
              ...(field ? { field: true } : {}),
              ...(field && contact ? { contact: true } : {}),
              expiresAt: {
                $cond: [{ $gt: ['$allowedFor', null] }, '$$REMOVE', expiresAt],
              },
            },
          },
        ],
        upsert: true,
      },
    })),
    { ordered: false },
  )
}

/** What is known of each address that was read outside. */
export async function readOutside(userId: string, addresses: string[]) {
  const byId = new Map(addresses.map((address) => [idOf(userId, address), address]))
  const rows = await destinations()
    .find({ _id: { $in: [...byId.keys()] } })
    .toArray()

  return rows.flatMap((row) => {
    const address = byId.get(row._id)

    return address ? [{ ...row, address }] : []
  })
}

export type OutsideAddress = Awaited<ReturnType<typeof readOutside>>[number]

export async function readOutsideEvidence(userId: string, addresses: string[]) {
  return (await readOutside(userId, addresses)).flatMap(({ evidence }) => evidence ?? [])
}

export async function allowDestinations(userId: string, agentId: string, addresses: string[]) {
  await destinations().updateMany(
    { _id: { $in: addresses.map((address) => idOf(userId, address)) } },
    { $addToSet: { allowedFor: agentId }, $unset: { expiresAt: '', refusedIn: '' } },
  )
}

export async function noteHanding(userId: string, addresses: string[], handing: Handing) {
  await destinations().updateMany(
    { _id: { $in: addresses.map((address) => idOf(userId, address)) } },
    { $set: { handing } },
  )
}

export async function refuseDestinations(userId: string, addresses: string[], turnKey: string) {
  await destinations().updateMany(
    { _id: { $in: addresses.map((address) => idOf(userId, address)) } },
    { $set: { refusedIn: turnKey } },
  )
}
