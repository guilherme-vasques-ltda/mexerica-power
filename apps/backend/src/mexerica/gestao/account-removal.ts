// Removing an account on an operator's order: access ends now, and the erasure that a person's own
// request starts after 30 days starts at once. It reports the state that erasure is really in.
import { ObjectId } from 'mongodb'

import { endAccountUse } from '@/lib/identity/account-deletion'
import { teams, users } from '@/lib/identity/shared'
import { logError } from '@/lib/observability'

import { blockAccount } from '../account-block'
import { deletionRequests, ownsSharedTeam } from '../team-data/origin/account-teams'
import { endRemovedUse } from '../team-data/origin/removed-use'
import { originErasurePass } from '../team-data/origin/run'
import { jobId, jobs } from '../team-data/origin/store'

export type RemovalState = {
  /**
   * `requested`: accepted, not started. `running`: under way. `waiting`: held, see `waitingFor`.
   * `erased`: the active system confirmed that nothing of the account is left in it.
   */
  state: 'requested' | 'running' | 'waiting' | 'erased'
  requestedAt: string
  dueAt: string
  waitingFor: 'team_transfer' | 'provider' | 'own_teams' | 'uncovered_data' | 'retry' | null
  erasedAt: string | null
  /** Ordered here, so it starts at once; otherwise the person asked, and may sign in until `dueAt`. */
  byOperator: boolean
}

const WAITING = {
  waiting_transfer: 'team_transfer',
  waiting_provider: 'provider',
  waiting_children: 'own_teams',
  // Data no eraser covers yet: it stays, and the account is never called erased while it does.
  pending_domains: 'uncovered_data',
  residue: 'uncovered_data',
} as const

export async function removalState(userId: string): Promise<RemovalState | null> {
  const request = await deletionRequests().findOne({ _id: userId })

  if (!request) return null
  const job = await jobs().findOne({ _id: jobId('account', userId, request.requestedAt) })
  const reason = job?.hold?.reason

  return {
    state: job?.state === 'done' ? 'erased' : !job ? 'requested' : reason ? 'waiting' : 'running',
    requestedAt: request.requestedAt.toISOString(),
    dueAt: request.dueAt.toISOString(),
    waitingFor:
      reason && job.state !== 'done'
        ? reason in WAITING
          ? WAITING[reason as keyof typeof WAITING]
          : 'retry'
        : null,
    erasedAt: job?.state === 'done' ? (job.receipt?.at.toISOString() ?? null) : null,
    byOperator: request.immediate === true,
  }
}

/** The latest deletions operators asked for, erased or not: an account leaves the list of people before its erasure ends. */
export async function recentRemovals(): Promise<({ id: string } & RemovalState)[]> {
  const requests = await deletionRequests()
    .find({ immediate: true }, { projection: { _id: 1 } })
    .sort({ updatedAt: -1 })
    .limit(50)
    .toArray()
  const states = await Promise.all(
    requests.map(async ({ _id }) => {
      const state = await removalState(_id)

      return state && { id: _id, ...state }
    }),
  )

  return states.filter((state) => state !== null)
}

/** What goes and what stays, said before the operator confirms. */
export async function removalEffects(userId: string) {
  const oid = new ObjectId(userId)
  const member = {
    deletedAt: { $exists: false },
    members: { $elemMatch: { userId: oid, deletedAt: { $exists: false } } },
  }
  const [shared, own, others] = await Promise.all([
    ownsSharedTeam(userId),
    teams().countDocuments({ ownerID: oid, deletedAt: { $exists: false } }),
    teams().countDocuments({ ...member, ownerID: { $ne: oid } }),
  ])

  return { ownsSharedTeam: shared, ownTeams: own, otherTeams: others }
}

/**
 * False when the account is gone or owns a team other people are in, which must be handed over
 * first. Asking again never makes a second request nor moves the first one's date.
 */
export async function removeAccount(
  userId: string,
  now = new Date(),
  erase: () => Promise<void> = originErasurePass,
  endUse = endAccountUse,
): Promise<'started' | 'owns_shared_team' | 'not_found'> {
  const account = await users().findOne(
    { _id: new ObjectId(userId), deletedAt: { $exists: false } },
    { projection: { email: 1 } },
  )

  if (!account) return 'not_found'
  if (await ownsSharedTeam(userId)) return 'owns_shared_team'
  await blockAccount(userId, now)
  // A request the person made keeps its own date, which names the erasure already tied to it.
  await deletionRequests().updateOne(
    { _id: userId },
    [
      {
        $set: {
          email: { $ifNull: ['$email', account.email] },
          requestedAt: { $ifNull: ['$requestedAt', now] },
          dueAt: { $min: ['$dueAt', now] },
          status: { $ifNull: ['$status', 'requested'] },
          immediate: true,
          cleanupPending: true,
          boxesPending: true,
          updatedAt: now,
        },
      },
    ],
    { upsert: true },
  )
  await endRemovedUse(userId, endUse)
  // The hourly sweep takes it up again wherever this stops, the cleanup above included.
  void erase().catch((error: unknown) => {
    logError('gestao.removal.erasure_failed', error)
  })

  return 'started'
}
