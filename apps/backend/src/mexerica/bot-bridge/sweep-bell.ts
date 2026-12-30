import { bridgeLinks, sweepScope } from './store'

import type { Bell } from './bell-rules'
import type { Link, Scope } from './store'

const CLAIM_MS = 60_000

export async function claimBell(
  claim: string,
  skipTeams: readonly string[],
  allowed?: readonly Scope[],
) {
  const now = new Date()
  const claimed = await bridgeLinks().findOneAndUpdate(
    {
      ...sweepScope(skipTeams, allowed),
      revoked: { $ne: true },
      bearer: { $exists: true },
      'bell.off': { $ne: true },
      'bell.dueAt': { $lte: now },
      $or: [{ 'bell.claimUntil': { $exists: false } }, { 'bell.claimUntil': { $lte: now } }],
      $expr: { $gt: ['$expiresAt', '$$NOW'] },
    },
    { $set: { 'bell.claim': claim, 'bell.claimUntil': new Date(now.getTime() + CLAIM_MS) } },
    { returnDocument: 'after' },
  )

  return claimed?.bell?.claim === claim ? (claimed as Link & { bell: Bell }) : null
}
