// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ObjectId as MongoObjectId } from 'mongodb'

import { withTransaction } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { revokeComposioOnTeamDeletion } from '@/mexerica/composio-departures'
import { revokeDriveMembership } from '@/mexerica/drive/departure'
import { revokeGuestFolderMembership } from '@/mexerica/guest-folders/store'
import { revokeProjectMembership } from '@/mexerica/shared-projects/store'
import { revokeSharedTaskMembership } from '@/mexerica/shared-tasks/departure'
import { protectTeamBoxes } from '@/mexerica/vault-readers'
import { requestUndeliveredTeamRefunds } from '@/mexerica/cloud-checkout/refund-state'
import { requestSubscriptionEndings } from '@/mexerica/cloud-checkout/subscription-end'

export type RemoveUserFromTeamResult =
  'removed' | 'team_not_found' | 'member_not_found' | 'owner' | 'self' | 'forbidden' | 'last_admin'

export async function removeUserFromTeam(
  teamId: string,
  userId: string,
  actorUserId: string,
): Promise<RemoveUserFromTeamResult> {
  if (
    !MongoObjectId.isValid(teamId) ||
    !MongoObjectId.isValid(userId) ||
    !MongoObjectId.isValid(actorUserId)
  ) {
    return 'member_not_found'
  }
  if (userId === actorUserId) {
    return 'self'
  }

  const teamObjectId = new MongoObjectId(teamId)
  const userObjectId = new MongoObjectId(userId)
  const team = await teams().findOne({
    _id: teamObjectId,
    deletedAt: { $exists: false },
  })

  if (!team) return 'team_not_found'
  if (team.ownerID.equals(userObjectId)) return 'owner'

  const activeMembers = team.members.filter((member) => !member.deletedAt)
  const actorObjectId = new MongoObjectId(actorUserId)
  const actor = activeMembers.find((member) => member.userId.equals(actorObjectId))

  if (!actor || actor.role !== 'ADMINISTRATOR') return 'forbidden'

  const target = activeMembers.find((member) => member.userId.equals(userObjectId))

  if (!target) return 'member_not_found'

  const activeAdmins = activeMembers.filter((member) => member.role === 'ADMINISTRATOR')

  if (target.role === 'ADMINISTRATOR' && activeAdmins.length <= 1) {
    return 'last_admin'
  }

  // Fence on the owner too: ownership can move to the target between the read and this write.
  let removed = false

  await withTransaction(async (session) => {
    const at = new Date()
    const result = await teams().updateOne(
      {
        _id: teamObjectId,
        deletedAt: { $exists: false },
        ownerID: { $ne: userObjectId },
        members: {
          $elemMatch: {
            userId: userObjectId,
            joinedAt: target.joinedAt,
            deletedAt: { $exists: false },
          },
        },
      },
      {
        $set: {
          'members.$.deletedAt': at,
          updatedAt: at,
        },
      },
      { session },
    )

    removed = result.modifiedCount > 0
    if (removed) {
      await revokeSharedTaskMembership(teamObjectId, target, at, session)
      await revokeDriveMembership(teamId, userId, session)
      await revokeGuestFolderMembership(teamId, userId, session)
      await revokeProjectMembership(teamId, userId, session)
    }
  })

  return removed ? 'removed' : 'member_not_found'
}

/**
 * Marks a team deleted and ends its Mexerica Plugins connections; false when it is already gone.
 * Refused while one of its Boxes holds the only copy of something in a person's Vault, or when
 * its Boxes are no longer the ones `listed`.
 */
export async function markTeamDeleted(
  teamId: string,
  listed?: { userId: string; deviceId: string }[],
  owner: { ownerID?: MongoObjectId } = {},
): Promise<boolean> {
  let deleted = false

  await withTransaction(async (session) => {
    deleted = false
    const current = {
      _id: new MongoObjectId(teamId),
      deletedAt: { $exists: false as const },
      ...owner,
    }
    const claimed = await teams().updateOne(
      current,
      { $set: { updatedAt: new Date() } },
      { session },
    )

    if (!claimed.matchedCount) return
    await protectTeamBoxes(teamId, session, listed)
    const result = await teams().updateOne(
      current,
      { $set: { deletedAt: new Date(), updatedAt: new Date() } },
      { session },
    )

    deleted = result.modifiedCount > 0
    if (deleted) await requestSubscriptionEndings(teamId, new Date(), session)
  })
  if (deleted)
    await Promise.all([
      requestUndeliveredTeamRefunds(teamId, new Date()),
      revokeComposioOnTeamDeletion(teamId),
    ])

  return deleted
}

export type DeleteTeamResult = 'deleted' | 'team_not_found' | 'forbidden'

/**
 * Soft-delete a whole team (disband). Owner-only. Sets the team-level
 * `deletedAt`, after which every membership/query filter
 * (`deletedAt: { $exists: false }`) excludes it, so the team disappears for all
 * members.
 */
export async function deleteTeam(
  teamId: string,
  actorUserId: string,
  listed?: { userId: string; deviceId: string }[],
  /** Runs once the caller is known to own the team, while its members still belong to it. */
  beforeDelete?: (teamId: string) => Promise<void>,
): Promise<DeleteTeamResult> {
  if (!MongoObjectId.isValid(teamId) || !MongoObjectId.isValid(actorUserId)) {
    return 'team_not_found'
  }

  const teamObjectId = new MongoObjectId(teamId)
  const actorObjectId = new MongoObjectId(actorUserId)
  const team = await teams().findOne({
    _id: teamObjectId,
    deletedAt: { $exists: false },
  })

  if (!team) return 'team_not_found'
  if (!team.ownerID.equals(actorObjectId)) return 'forbidden'
  await beforeDelete?.(teamId)

  const deleted = await markTeamDeleted(teamId, listed, { ownerID: actorObjectId })

  return deleted ? 'deleted' : 'team_not_found'
}

export type LeaveTeamResult =
  'left' | 'team_not_found' | 'member_not_found' | 'owner' | 'last_admin'

/**
 * Soft-leave a team: the acting user removes their own membership. The owner
 * can't leave (they must delete the team or transfer ownership first), and the
 * last remaining admin can't leave — mirrors the guards in removeUserFromTeam,
 * only self-scoped.
 */
export async function leaveTeam(teamId: string, actorUserId: string): Promise<LeaveTeamResult> {
  if (!MongoObjectId.isValid(teamId) || !MongoObjectId.isValid(actorUserId)) {
    return 'member_not_found'
  }

  const teamObjectId = new MongoObjectId(teamId)
  const actorObjectId = new MongoObjectId(actorUserId)
  const team = await teams().findOne({
    _id: teamObjectId,
    deletedAt: { $exists: false },
  })

  if (!team) return 'team_not_found'
  if (team.ownerID.equals(actorObjectId)) return 'owner'

  const activeMembers = team.members.filter((member) => !member.deletedAt)
  const self = activeMembers.find((member) => member.userId.equals(actorObjectId))

  if (!self) return 'member_not_found'

  const activeAdmins = activeMembers.filter((member) => member.role === 'ADMINISTRATOR')

  if (self.role === 'ADMINISTRATOR' && activeAdmins.length <= 1) {
    return 'last_admin'
  }

  // Close the check-then-write race: an admin is only removed if the write
  // itself still sees more than one active admin, so two admins leaving
  // concurrently can't both clear the in-memory guard and strand the team
  // with zero admins.
  const lastAdminGuard =
    self.role === 'ADMINISTRATOR'
      ? {
          $expr: {
            $gt: [
              {
                $size: {
                  $filter: {
                    input: '$members',
                    as: 'm',
                    cond: {
                      $and: [{ $eq: ['$$m.role', 'ADMINISTRATOR'] }, { $not: ['$$m.deletedAt'] }],
                    },
                  },
                },
              },
              1,
            ],
          },
        }
      : {}

  let removed = false

  await withTransaction(async (session) => {
    const at = new Date()
    const result = await teams().updateOne(
      {
        _id: teamObjectId,
        deletedAt: { $exists: false },
        ownerID: { $ne: actorObjectId },
        members: {
          $elemMatch: {
            userId: actorObjectId,
            joinedAt: self.joinedAt,
            deletedAt: { $exists: false },
          },
        },
        ...lastAdminGuard,
      },
      {
        $set: {
          'members.$.deletedAt': at,
          updatedAt: at,
        },
      },
      { session },
    )

    removed = result.modifiedCount > 0
    if (removed) {
      await revokeSharedTaskMembership(teamObjectId, self, at, session)
      await revokeDriveMembership(teamId, actorUserId, session)
      await revokeGuestFolderMembership(teamId, actorUserId, session)
      await revokeProjectMembership(teamId, actorUserId, session)
    }
  })

  if (removed) return 'left'

  // The member was active moments ago, so a zero-match write means a
  // concurrent change won the race: for an admin that's the atomic last-admin
  // guard firing, otherwise the membership was already removed.
  return self.role === 'ADMINISTRATOR' ? 'last_admin' : 'member_not_found'
}
