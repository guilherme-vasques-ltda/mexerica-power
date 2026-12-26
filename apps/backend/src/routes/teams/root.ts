// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ObjectId } from 'mongodb'
import { z } from 'zod'

import { reissueFreeBox, startFirstTeamBox } from '@/lib/agent/devices/box-first-team'
import { hasPublicEmailDomain } from '@/lib/email-domains'
import { AppError } from '@/lib/errors'
import {
  createTeamForUser,
  getDiscoverableTeamsForEmail,
  getMyTeams,
  getTeamMembership,
  joinTeamByEmailDomain,
} from '@/lib/identity'
import { normalizeInviteeEmail } from '@/lib/team-invitations'
import { pending } from '@/mexerica/team-invitations/list'
import { teamInvitations } from '@/models'
import { zv } from '@/lib/validate'

import type { AuthVariables } from '@/middleware/auth'
import type { Hono } from 'hono'

const createTeamSchema = z.object({
  name: z.string().trim().min(1).max(80),
})

export function registerTeamsRootRoutes(teamsRoutes: Hono<{ Variables: AuthVariables }>) {
  teamsRoutes.get('/', async (c) => {
    const userId = c.get('userId')
    const teams = await getMyTeams(userId)
    const viewerEmailDomainPublic = hasPublicEmailDomain(c.get('userEmail'))

    // Every app lists teams when it opens; a user with no computer left gets the free Box again (#6123).
    void reissueFreeBox(userId, teams)

    return c.json({
      teams: teams.map((t) => ({ ...t, isOwner: t.ownerID === userId, viewerEmailDomainPublic })),
    })
  })

  teamsRoutes.post('/', zv('json', createTeamSchema), async (c) => {
    const userId = c.get('userId')
    const { name } = c.req.valid('json')
    const team = await createTeamForUser(userId, name)

    // Not awaited: the team is made whether or not its free Box starts (#4186).
    void startFirstTeamBox(userId, team.id)

    // `createTeamForUser` reports the creator's seeded role, so this response
    // carries the same fields GET / does. Clients adopt it as the active team
    // without refetching — a role-less team here reads as "not an admin" and
    // locks the creator out of every admin-only surface.
    return c.json(
      {
        team: {
          ...team,
          isOwner: true,
          viewerEmailDomainPublic: hasPublicEmailDomain(c.get('userEmail')),
        },
      },
      201,
    )
  })

  // Workspace discovery by email domain: teams that list the signed-in user's
  // email domain in allowedEmailDomains and that the user hasn't joined yet.
  // Registered before the `/:teamId` mount so the static segment wins.
  teamsRoutes.get('/discoverable', async (c) => {
    const teams = await getDiscoverableTeamsForEmail(c.get('userId'), c.get('userEmail'))

    return c.json({ teams })
  })

  teamsRoutes.post('/discoverable/:teamId/join', async (c) => {
    const teamId = c.req.param('teamId')

    if (!ObjectId.isValid(teamId)) {
      throw new AppError(400, 'invalid_id', `Invalid teamId: ${teamId}`)
    }
    const result = await joinTeamByEmailDomain(teamId, c.get('userId'), c.get('userEmail'))

    if (result.kind === 'team_not_found') {
      throw new AppError(404, 'team_not_found', 'Team not found')
    }
    if (result.kind === 'not_allowed') {
      throw new AppError(
        403,
        'domain_not_allowed',
        'Your email domain is not allowed to join this team',
      )
    }
    const existing = result.kind === 'already_member'
    const membership = existing
      ? await getTeamMembership(c.get('userId'), teamId)
      : { team: result.team, role: 'EDITOR' as const }

    if (!membership) throw new AppError(404, 'team_not_found', 'Team not found')

    // Older clients can choose the domain while an invitation is open. Close the duplicate
    // without applying its proposed role. Repeating the join is safe after a lost response.
    await teamInvitations().updateMany(
      {
        teamId: new ObjectId(teamId),
        inviteeEmail: normalizeInviteeEmail(c.get('userEmail')),
        ...pending,
      },
      { $set: { acceptedAt: new Date() } },
    )

    return c.json(
      {
        team: {
          ...membership.team,
          isOwner: membership.team.ownerID === c.get('userId'),
          role: membership.role,
        },
        ...(existing ? { alreadyMember: true } : {}),
      },
      existing ? 200 : 201,
    )
  })
}
