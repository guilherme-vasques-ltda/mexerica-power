import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { ObjectId } from 'mongodb'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'
import { requireTeamRole } from '@/middleware/auth/core'

import { toolkitSlug } from './composio-catalog'
import { holdMemberRows, withTeamRow } from './composio-connection-slots'
import { composioConnections } from './composio-connections'
import { membershipIn, normalizeId, teamMembers } from './composio-departure-marks'
import { movedBindingHidden } from './composio-figma-live'
import { removeBindingOrigin } from './composio-figma-migrated'
import { adminTeamRows } from './composio-figma-migration'
import { queueRevocation } from './composio-revocation-queue'
import { composioShareAdapter } from './composio-share-requests'
import {
  leavingAmong,
  listedNowIn,
  listedTeamConnections,
  ownershipOf,
  teamConnectionsOn,
} from './composio-team-connections'
import { createShareRequestRoutes } from './connection-share-requests'
import { forgetRemovedRows, moveTeamNames } from './team-data/sign-in-erasure'

import type { ComposioConnection } from './composio-connections'
import type { TeamFlags } from './composio-team-connections'
import type { ShareAdapter } from './connection-share-adapter'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { ClientSession } from 'mongodb'

const objectId = z.string().regex(/^[0-9a-fA-F]{24}$/u)
const MAX_LISTED = 1000

// A reconnection names a stopped team connection: it keeps that id, name and number, but
// nothing the provider returns proves the account is the same one, so it is closed to every
// member again. An earlier server ignored it and made a new connection, closed the same way.
const startBody = z
  .object({ toolkit: toolkitSlug, reconnect: z.string().min(1).max(64).optional() })
  .strict()
const completeBody = z
  .object({
    state: z.string().min(1).max(128),
    code: z.string().min(1).max(128),
    asNew: z.boolean().optional(),
  })
  .strict()
// The list's revision the screen read: a list saved from an older one is refused, so a member
// taken off is only listed again by a choice made on the current list.
const membersBody = z
  .object({
    memberAllowList: z.array(objectId).max(MAX_LISTED),
    listRevision: z.number().int().min(0),
  })
  .strict()

const notFound = () => new AppError(404, 'composio_connection_not_found', 'Connection not found')

type TeamArgs = { teamId: string; userId: string; space: 'team' }
type TeamStore = {
  start(args: TeamArgs & { toolkit: string; reconnect?: string }): Promise<unknown>
  complete(
    args: TeamArgs & { state: string; code: string; asNew?: boolean },
  ): Promise<ComposioConnection>
  /** Sends the queued revocations of these accounts now; what fails waits for the sweep. */
  revokeQueued(accountIds: string[]): Promise<void>
}
type Views = (
  userId: string,
  rows: ComposioConnection[],
  names: boolean,
  role?: string,
) => Promise<object[]>

/** An administrator whose account is on its way out changes nothing here. */
async function refuseLeaving(userId: string, session?: ClientSession) {
  if ((await leavingAmong([userId], session)).size) {
    throw new AppError(403, 'forbidden', 'This account is being deleted')
  }
}

const sharesOff = () =>
  new AppError(404, 'composio_share_requests_disabled', 'Share requests are not available')

/**
 * Team connections (MEP-96), under the member routes, which already require a signed-in
 * session. Only an administrator connects, lists members and removes one; a member lists
 * only the ones that list them, without the account. With the switch off, nothing is here.
 */
export function createTeamConnectionRoutes(deps: {
  flags: TeamFlags & { mexericaConnectionNames: boolean }
  store: TeamStore
  views: Views
  shares?: ShareAdapter
}) {
  const { flags, store, views } = deps
  const app = new Hono<{ Variables: TeamAuthVariables }>()
  const admin = requireTeamRole('ADMINISTRATOR')
  const viewsOf = async (
    teamId: string,
    userId: string,
    rows: ComposioConnection[],
    role: string | undefined,
  ) => {
    const named = (await views(userId, rows, flags.mexericaConnectionNames, role)).map(
      (view, index) => ({ ...view, ...ownershipOf(rows[index]!, userId) }),
    )

    if (role !== 'ADMINISTRATOR') return named
    const doc = await teamMembers(teamId)
    // Who is leaving cannot be listed again, so a list read here can be saved as it is.
    const leaving = await leavingAmong(rows.flatMap((row) => row.memberAllowList ?? []))

    return named.map((view, index) => {
      const row = rows[index]!

      return {
        ...view,
        memberAllowList: listedNowIn(doc, row).filter(
          (member) => !leaving.has(normalizeId(member)),
        ),
        listRevision: row.listRevision ?? 0,
        authorizedBy: row.authorizedBy ?? null,
        ...(row.orphanedAt ? { orphanedAt: row.orphanedAt.toISOString() } : {}),
      }
    })
  }

  app.use(
    '*',
    createMiddleware<{ Variables: TeamAuthVariables }>(async (_c, next) => {
      if (!teamConnectionsOn(flags)) {
        throw new AppError(
          404,
          'composio_team_connections_disabled',
          'Team connections are not available',
        )
      }
      await next()
    }),
  )
  // A member's own connection offered to the team (MEP-96, plan 8.3). It shows and moves names,
  // so it needs them on. Whoever is being deleted reads and changes no request, as on the list.
  app.use('/requests/*', async (c, next) => {
    if (!flags.mexericaConnectionNames) throw sharesOff()
    await refuseLeaving(c.get('userId'))
    await next()
  })
  app.route('/requests', createShareRequestRoutes(deps.shares ?? composioShareAdapter()))

  app.get('/', async (c) => {
    const teamId = c.get('teamId')
    const userId = c.get('userId')
    const role = c.get('teamRole')

    // Someone whose account is on its way out reads nothing here, not even as an administrator.
    if ((await leavingAmong([userId])).size) return c.json({ version: 1 as const, connections: [] })
    const rows =
      role === 'ADMINISTRATOR'
        ? await adminTeamRows(teamId)
        : await listedTeamConnections(teamId, userId)

    return c.json({ version: 1 as const, connections: await viewsOf(teamId, userId, rows, role) })
  })

  app.post('/start', admin, zv('json', startBody), async (c) => {
    const { toolkit, reconnect } = c.req.valid('json')

    await refuseLeaving(c.get('userId'))

    return c.json(
      await store.start({
        teamId: c.get('teamId'),
        userId: c.get('userId'),
        toolkit,
        ...(reconnect === undefined ? {} : { reconnect }),
        space: 'team',
      }),
    )
  })

  app.post('/complete', admin, zv('json', completeBody), async (c) => {
    const body = c.req.valid('json')
    const userId = c.get('userId')

    await refuseLeaving(userId)
    const connection = await store.complete({
      teamId: c.get('teamId'),
      userId,
      state: body.state,
      code: body.code,
      ...(body.asNew === undefined ? {} : { asNew: body.asNew }),
      space: 'team',
    })
    const [view] = await viewsOf(c.get('teamId'), userId, [connection], c.get('teamRole'))

    return c.json(view)
  })

  app.patch('/:id/members', admin, zv('json', membersBody), async (c) => {
    const teamId = normalizeId(c.get('teamId'))
    const id = c.req.param('id')
    const userId = c.get('userId')
    const body = c.req.valid('json')
    const listed = [...new Set(body.memberAllowList.map(normalizeId))]
    let updated: ComposioConnection | null = null

    if (!ObjectId.isValid(id)) throw notFound()
    await withTeamRow(teamId, async (session) => {
      updated = null
      await holdMemberRows([...listed, userId], session)
      await refuseLeaving(userId, session)
      const row = await composioConnections().findOne(
        { _id: new ObjectId(id), teamId, space: 'team' },
        { session },
      )

      if (!row || movedBindingHidden(row)) return
      if ((row.listRevision ?? 0) !== body.listRevision) {
        throw new AppError(409, 'composio_team_list_changed', 'The list changed; read it again')
      }
      const doc = await teamMembers(teamId, session)
      const leaving = await leavingAmong(listed, session)
      const listedAs: Record<string, number> = {}

      for (const member of listed) {
        const membership = membershipIn(doc, member)

        if (membership.state !== 'active' || leaving.has(member)) {
          throw new AppError(400, 'composio_team_member_unknown', 'Only team members can be listed')
        }
        // Still on the row from an entry that ended: sending them back is not choosing them again.
        // They come off, and only a later list that names them again brings them back.
        const stale =
          (row.memberAllowList ?? []).includes(member) &&
          row.listedAs?.[member] !== membership.generation

        if (!stale) listedAs[member] = membership.generation
      }
      updated = await composioConnections().findOneAndUpdate(
        { _id: row._id },
        {
          $set: {
            memberAllowList: listed.filter((member) => Object.hasOwn(listedAs, member)),
            listedAs,
            updatedAt: new Date(),
          },
          $inc: { listRevision: 1 },
        },
        { session, returnDocument: 'after' },
      )
    })
    if (!updated) throw notFound()
    const [view] = await viewsOf(teamId, userId, [updated], c.get('teamRole'))

    return c.json(view)
  })

  app.delete('/:id', admin, async (c) => {
    const teamId = normalizeId(c.get('teamId'))
    const id = c.req.param('id')
    let accountId: string | undefined
    let held = false

    if (!ObjectId.isValid(id)) throw notFound()
    await withTeamRow(teamId, async (session) => {
      accountId = undefined
      await holdMemberRows([c.get('userId')], session)
      await refuseLeaving(c.get('userId'), session)
      const row = await composioConnections().findOne(
        { _id: new ObjectId(id), teamId, space: 'team' },
        { session },
      )

      if (!row || movedBindingHidden(row)) return
      held = await removeBindingOrigin(row, c.get('userId'), session)
      accountId = row.composioAccountId
      if (!held) {
        await queueRevocation(
          accountId,
          { teamId: row.teamId, userId: row.authorizedBy ?? '' },
          'team_removed',
          session,
        )
      }
      await composioConnections().deleteOne({ _id: row._id }, { session })
      await forgetRemovedRows([row], c.get('userId'), session)
      await moveTeamNames(row.teamId, row.toolkit, session)
    })
    if (!accountId) throw notFound()
    if (!held) await store.revokeQueued([accountId]).catch(() => undefined)

    return c.body(null, 204)
  })

  return app
}
