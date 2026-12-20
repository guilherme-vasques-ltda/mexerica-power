import { createHash } from 'node:crypto'

import { MongoServerError } from 'mongodb'

import { withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { fileTransferAdmissions } from '@/models'

import { labReceipts } from './upload-lab-store'

import type { UploadPart, UploadScope, UploadTicketClaim } from './upload-contract'

const windowMs = 60 * 60_000
const windowLimit = 12
const accountKey = (id: string) => createHash('sha256').update(id).digest('hex')

export const eraseLabQuota = (scope: { team: string } | { account: string }) => {
  const pattern =
    'team' in scope
      ? /^[a-fA-F0-9]{24}$/u.test(scope.team) &&
        new RegExp(`^lab:${scope.team.toLowerCase()}:`, 'u')
      : new RegExp(`^lab:[a-f0-9]{24}:${accountKey(scope.account)}:`, 'u')

  return pattern ? fileTransferAdmissions().deleteMany({ _id: pattern }) : Promise.resolve()
}

export function labTicketClaim(id: string, scope: UploadScope, now: number): UploadTicketClaim {
  const marker = Math.floor(now / windowMs)
  const key = `lab:${scope.team}:${accountKey(scope.account)}:${String(marker)}`

  return async (expected, next) => {
    const counters = fileTransferAdmissions()

    try {
      await counters.updateOne(
        { _id: key },
        { $setOnInsert: { count: 0, bytes: 0, expiresAt: new Date((marker + 2) * windowMs) } },
        { upsert: true },
      )
    } catch (error) {
      if (!(error instanceof MongoServerError) || error.code !== 11000) throw error
    }
    let reserved: UploadPart | null = null

    await withTransaction(async (session) => {
      reserved = await labReceipts().findOneAndUpdate(
        { _id: id, ...expected },
        { $set: next },
        { returnDocument: 'after', session },
      )

      if (!reserved) return
      const counted = await counters.updateOne(
        { _id: key, count: { $lt: windowLimit } },
        { $inc: { count: 1 } },
        { session },
      )

      if (!counted.matchedCount)
        throw new AppError(429, 'upload_window_limited', 'Too many upload checks in this window.')
    })

    return reserved
  }
}
