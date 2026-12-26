// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'
import { getTeamMembers } from '@/lib/identity'
import { teamInvitations } from '@/models'
import { registerTeamsRootRoutes } from '@/routes/teams/root'

import { col, ids, seedTeam, seedUser } from '../team-data/origin/fixtures'

import { invitationPage } from './list'

import type { AuthVariables } from '@/middleware/auth'

describe.skipIf(!process.env.TEST_MONGODB_URI)('invitation history and team discovery', () => {
  beforeAll(async () => {
    await connectDb()
  })
  afterAll(async () => {
    await closeDb()
  })

  for (const size of [199, 200, 201])
    test(`${size} newer responses cannot hide an older invitation`, async () => {
      const teamId = new ObjectId()
      const inviteeEmail = `${ids().hex}@acme.dev`
      const row = { teamId, inviteeEmail, inviterId: new ObjectId(), invitedAt: new Date() }
      const older = { ...row, _id: new ObjectId(), invitedAt: new Date(0) }

      await teamInvitations().insertMany([
        older,
        ...Array.from({ length: size }, (_, i) => ({
          ...row,
          _id: new ObjectId(),
          ...(i % 2 ? { rejectedAt: new Date() } : { acceptedAt: new Date() }),
        })),
      ])
      for (const scope of [{ teamId }, { inviteeEmail }]) {
        const page = await invitationPage(scope, { pending: 'true' })

        expect(page.invitations.map((item) => item._id)).toEqual([older._id])
        expect(page.nextCursor).toBeUndefined()
      }
      expect((await invitationPage({ teamId }, {})).invitations).toHaveLength(200)
    })

  test('201 pending invitations with identical timestamps survive a cancellation between pages', async () => {
    const teamId = new ObjectId()
    const row = { teamId, inviterId: new ObjectId(), invitedAt: new Date() }
    const pending = Array.from({ length: 201 }, () => ({
      ...row,
      _id: new ObjectId(),
      inviteeEmail: `${ids().hex}@acme.dev`,
    }))

    await teamInvitations().insertMany(pending)
    const first = await invitationPage({ teamId }, { pending: 'true' })

    expect(first.invitations).toHaveLength(200)
    await teamInvitations().updateOne(
      { _id: pending[200]!._id },
      { $set: { rejectedAt: new Date() } },
    )
    const next = await invitationPage({ teamId }, { pending: 'true', cursor: first.nextCursor! })

    expect(next.invitations.map((item) => item._id)).toEqual([pending[0]!._id])
    expect(next.nextCursor).toBeUndefined()
    await expect(
      invitationPage({ teamId }, { pending: 'true', cursor: 'broken' }),
    ).rejects.toMatchObject({ code: 'invalid_cursor' })
  })

  test('a domain join settles only the matching invitation and a retry returns the effective role', async () => {
    const email = `${ids().hex}@acme.dev`
    const user = await seedUser(email)
    const owner = await seedUser(`${ids().hex}@acme.dev`)
    const teamId = await seedTeam(owner)
    const app = new Hono<{ Variables: AuthVariables }>()

    app.use('*', async (c, next) => {
      c.set('userId', user.toHexString())
      c.set('userEmail', email)
      await next()
    })
    registerTeamsRootRoutes(app)
    const join = () => app.request(`/discoverable/${teamId.toHexString()}/join`, { method: 'POST' })
    const invitation = { teamId, inviterId: owner, inviteeEmail: email, invitedAt: new Date() }

    await col('teams').updateOne({ _id: teamId }, { $set: { allowedEmailDomains: ['acme.dev'] } })
    await teamInvitations().insertMany([
      { ...invitation, _id: new ObjectId(), role: 'ADMINISTRATOR' },
      { ...invitation, _id: new ObjectId(), teamId: new ObjectId() },
    ])
    expect(await (await join()).json()).toMatchObject({ team: { role: 'EDITOR', isOwner: false } })
    expect(
      (await invitationPage({ inviteeEmail: email }, { pending: 'true' })).invitations,
    ).toHaveLength(1)
    await col('teams').updateOne(
      { _id: teamId, 'members.userId': user },
      { $set: { 'members.$.role': 'VIEWER' } },
    )
    expect(await (await join()).json()).toMatchObject({
      team: { role: 'VIEWER' },
      alreadyMember: true,
    })
    const members = await getTeamMembers(teamId.toHexString())

    expect(members.filter((m) => m.isOwner).map((m) => m.id)).toEqual([owner.toHexString()])
    expect(members).toHaveLength(2)
  })
})
