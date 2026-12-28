// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { addUserToTeam, getTeamMembership, getTeamsByIds } from '@/lib/identity'
import {
  invitationRole,
  normalizeInviteeEmail,
  serializeTeamInvitation,
} from '@/lib/team-invitations'
import { requireAuth } from '@/middleware/auth'
import { invitationPage } from '@/mexerica/team-invitations/list'
import { teamInvitations } from '@/models'

import type { NuphosTeamRole } from '@/lib/identity/types'
import type { AuthVariables } from '@/middleware/auth'
import type { TeamInvitation } from '@/models'

/** Admin only while whoever invited is still an admin of the team; Editor otherwise. */
async function roleOnAccept(invitation: TeamInvitation): Promise<NuphosTeamRole> {
  const role = invitationRole(invitation)

  if (role !== 'ADMINISTRATOR') return role
  const inviter = await getTeamMembership(
    invitation.inviterId.toHexString(),
    invitation.teamId.toHexString(),
  )

  return inviter?.role === 'ADMINISTRATOR' ? role : 'EDITOR'
}

export const invitationsRoutes = new Hono<{ Variables: AuthVariables }>()
invitationsRoutes.use('*', requireAuth)

invitationsRoutes.get('/', async (c) => {
  const inviteeEmail = normalizeInviteeEmail(c.get('userEmail'))
  const { invitations, nextCursor } = await invitationPage({ inviteeEmail }, c.req.query())
  const teamIds = invitations.map((invitation) => invitation.teamId.toHexString())
  const teams = await getTeamsByIds(teamIds)
  const teamsById = new Map(teams.map((team) => [team.id, team]))

  return c.json({
    nextCursor,
    invitations: invitations.map((invitation) =>
      serializeTeamInvitation(invitation, teamsById.get(invitation.teamId.toHexString())),
    ),
  })
})

invitationsRoutes.post('/:invitationId/accept', async (c) => {
  const invitationId = c.req.param('invitationId')

  if (!ObjectId.isValid(invitationId)) {
    throw new AppError(400, 'invalid_id', `Invalid invitationId: ${invitationId}`)
  }

  const inviteeEmail = normalizeInviteeEmail(c.get('userEmail'))
  const acceptedAt = new Date()
  const invitation = await teamInvitations().findOneAndUpdate(
    {
      _id: new ObjectId(invitationId),
      inviteeEmail,
      acceptedAt: { $exists: false },
      rejectedAt: { $exists: false },
    },
    { $set: { acceptedAt } },
    { returnDocument: 'after' },
  )

  if (!invitation) {
    // A second window or a domain join may have confirmed this invitation already.
    // Never recreate membership from a historical invitation.
    const previous = await teamInvitations().findOne({
      _id: new ObjectId(invitationId),
      inviteeEmail,
      acceptedAt: { $exists: true },
      rejectedAt: { $exists: false },
    })
    const member =
      previous && (await getTeamMembership(c.get('userId'), previous.teamId.toHexString()))

    if (!previous || !member)
      throw new AppError(404, 'invitation_not_found', 'Invitation not found')

    return c.json({
      invitation: {
        ...serializeTeamInvitation({ ...previous, role: member.role }),
        alreadyMember: true,
      },
    })
  }

  const teamIdStr = invitation.teamId.toHexString()

  const rollbackAcceptedAt = () =>
    teamInvitations().updateOne({ _id: invitation._id, acceptedAt }, { $unset: { acceptedAt: '' } })
  const rollbackAcceptedAtOrThrow = async () => {
    let result

    try {
      result = await rollbackAcceptedAt()
    } catch {
      throw new AppError(
        500,
        'invitation_rollback_failed',
        'Failed to roll back invitation acceptance',
      )
    }
    if (result.modifiedCount !== 1) {
      throw new AppError(
        500,
        'invitation_rollback_failed',
        'Failed to roll back invitation acceptance',
      )
    }
  }

  const userId = c.get('userId')
  let current
  let role: NuphosTeamRole

  try {
    current = await getTeamMembership(userId, teamIdStr)
    role = current?.role ?? (await roleOnAccept(invitation))
    if (!current && !(await addUserToTeam(teamIdStr, userId, role))) {
      // Another client may have joined by domain while this invitation was open.
      current = await getTeamMembership(userId, teamIdStr)
      if (!current) throw new AppError(404, 'team_not_found', 'Team not found')
      role = current.role
    }
  } catch (e) {
    await rollbackAcceptedAtOrThrow()
    throw e
  }

  return c.json({
    invitation: {
      ...serializeTeamInvitation({ ...invitation, role }),
      ...(current ? { alreadyMember: true } : {}),
    },
  })
})

invitationsRoutes.post('/:invitationId/reject', async (c) => {
  const invitationId = c.req.param('invitationId')

  if (!ObjectId.isValid(invitationId)) {
    throw new AppError(400, 'invalid_id', `Invalid invitationId: ${invitationId}`)
  }

  const inviteeEmail = normalizeInviteeEmail(c.get('userEmail'))
  const rejectedAt = new Date()
  const invitation = await teamInvitations().findOneAndUpdate(
    {
      _id: new ObjectId(invitationId),
      inviteeEmail,
      acceptedAt: { $exists: false },
      rejectedAt: { $exists: false },
    },
    { $set: { rejectedAt } },
    { returnDocument: 'after' },
  )

  if (!invitation) {
    throw new AppError(404, 'invitation_not_found', 'Invitation not found')
  }

  return c.json({
    invitation: serializeTeamInvitation(invitation),
  })
})
