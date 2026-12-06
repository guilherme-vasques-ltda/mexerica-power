import { Hono } from 'hono'
import { z } from 'zod'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'
import { requireTeamRole } from '@/middleware/auth/core'

import { normalizeId } from './composio-departure-marks'
import { administratorNow } from './composio-connection-slots'
import { leavingAmong } from './composio-team-connections'
import { nameTaken, normalizeName } from './connection-names'

import type { ShareAdapter, Shareable } from './connection-share-adapter'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { ClientSession } from 'mongodb'

/** One open request per connection: a member offers their own private connection to the team. */
export type ShareRequest = {
  _id: string
  kind: string
  teamId: string
  connectionId: string
  requestedBy: string
  /** This offer's own id: asking again after a refusal or a cancel is another offer. */
  offer: string
  createdAt: Date
}

export const shareRequests = () =>
  db().collection<ShareRequest>('mexerica_connection_share_requests')

type NameEntry = {
  id: string
  identity?: string
  number: number | null
  name: string | null
  revision: number
}
type NameState = { _id: string; revision: number; nextNumber: number; entries: NameEntry[] }

const names = () => db().collection<NameState>('mexerica_connection_names')

const notFound = () => new AppError(404, 'connection_not_found', 'Connection not found')
const changed = () =>
  new AppError(409, 'connection_names_changed', 'Connections changed; review and try again')
const forbidden = () => new AppError(403, 'forbidden', 'Not allowed any more')
const unavailable = () =>
  new AppError(409, 'connection_name_unavailable', 'This name is already used in the team')

/** Deletes the request only while it is still the offer that was read; rolled back with the rest. */
const consumed = ({ _id, offer }: ShareRequest, session: ClientSession) =>
  shareRequests().deleteOne({ _id, offer }, { session })

/**
 * The name and number it will have in the team: the name chosen, else its own when it has one,
 * else the team's next free number. `revision` adds the team space's and the owner's, which only
 * grow, so a rename in either changes it; approving must still match it.
 */
async function preview(shareable: Shareable, session?: ClientSession, chosen?: string | null) {
  const team = await names().findOne({ _id: shareable.teamScope }, { session })
  const personal = await names().findOne({ _id: shareable.personalScope }, { session })
  const own = personal?.entries.find((entry) => entry.id === shareable.id)
  const name = chosen ?? own?.name ?? null
  const number = team?.nextNumber ?? 1

  return {
    team,
    personal,
    own,
    name,
    number,
    displayName: name ?? `${shareable.serviceLabel} ${String(number)}`,
    nameAvailable: name === null || !nameTaken(name, shareable.serviceLabel, team?.entries ?? []),
    revision: (team?.revision ?? 0) + (personal?.revision ?? 0),
  }
}

/** Moves a space's revision, created empty when there is none, so a rename that read it starts again. */
const moveSpace = (scope: string, session: ClientSession) =>
  names().updateOne(
    { _id: scope },
    { $inc: { revision: 1 }, $setOnInsert: { entries: [], nextNumber: 1 } },
    { upsert: true, session },
  )

const requestId = (kind: string, connectionId: string) => `${kind}:${connectionId}`
const createBody = z.object({ id: z.string().min(1).max(64) }).strict()
const approveBody = z
  .object({ revision: z.number().int().min(0), name: z.string().max(512).optional() })
  .strict()

/**
 * Requests to make a member's own connection a team connection (MEP-96, plan 8.3). The member
 * asks, only an administrator sees and decides, and the connection keeps its id, so its bots'
 * choices stay. A member never learns of another's private connection through here.
 */
export function createShareRequestRoutes(adapter: ShareAdapter) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()
  const admin = requireTeamRole('ADMINISTRATOR')
  const same = (a: string, b: string) => normalizeId(a) === normalizeId(b)

  app.post('/', zv('json', createBody), async (c) => {
    const teamId = c.get('teamId')
    const userId = c.get('userId')
    const { id } = c.req.valid('json')
    const shareable = await adapter.privateOne(teamId, id)

    if (!shareable || !same(shareable.ownerId, userId)) throw notFound()
    const request: ShareRequest = {
      _id: requestId(adapter.kind, shareable.id),
      kind: adapter.kind,
      teamId: normalizeId(teamId),
      connectionId: shareable.id,
      requestedBy: normalizeId(userId),
      offer: crypto.randomUUID(),
      createdAt: new Date(),
    }

    await adapter.locked(teamId, userId, async (session) => {
      // Under its owner's lock, the one an account's removal takes: none is recorded after it.
      if (!(await adapter.privateOne(teamId, id, session))) throw notFound()
      if ((await leavingAmong([userId], session)).size) throw forbidden()
      await shareRequests().updateOne(
        { _id: request._id },
        { $setOnInsert: request },
        { upsert: true, session },
      )
    })

    return c.json({ connectionId: shareable.id }, 201)
  })

  app.get('/', admin, async (c) => {
    const teamId = c.get('teamId')
    const requests = []

    for (const request of await shareRequests()
      .find({ teamId: normalizeId(teamId), kind: adapter.kind })
      .sort({ createdAt: 1, _id: 1 })
      .toArray()) {
      const shareable = await adapter.privateOne(teamId, request.connectionId)

      if (!shareable || !same(shareable.ownerId, request.requestedBy)) {
        await shareRequests().deleteOne({ _id: request._id })
        continue
      }
      await adapter.teamNames(teamId, c.get('userId'), shareable)
      const { name, number, displayName, nameAvailable, revision } = await preview(shareable)

      requests.push({
        connectionId: request.connectionId,
        requestedBy: request.requestedBy,
        createdAt: request.createdAt.toISOString(),
        ...shareable.view,
        identity: shareable.identity,
        preview: { name, number, displayName, nameAvailable, revision },
      })
    }

    return c.json({ version: 1 as const, requests })
  })

  app.post('/:connectionId/approve', admin, zv('json', approveBody), async (c) => {
    const teamId = c.get('teamId')
    const connectionId = c.req.param('connectionId')
    const body = c.req.valid('json')
    const chosen = body.name === undefined ? undefined : normalizeName(body.name)
    const request = await shareRequests().findOne({ _id: requestId(adapter.kind, connectionId) })

    if (request?.teamId !== normalizeId(teamId)) throw notFound()
    let gone = false

    await adapter.locked(teamId, request.requestedBy, async (session) => {
      gone = false
      if (!(await administratorNow(teamId, c.get('userId'), session))) throw forbidden()
      const shareable = await adapter.privateOne(teamId, connectionId, session)

      if (!shareable || !same(shareable.ownerId, request.requestedBy)) {
        gone = true
        await shareRequests().deleteOne({ _id: request._id }, { session })

        return
      }
      // One cancelled, or cancelled and made again, while this waited for the locks fails it.
      if ((await consumed(request, session)).deletedCount !== 1) throw notFound()
      const seen = await preview(shareable, session, chosen)
      const { name } = seen

      if (seen.revision !== body.revision) throw changed()
      if (!seen.nameAvailable) throw unavailable()
      await adapter.share(teamId, shareable, c.get('userId'), session)
      const entry: NameEntry = {
        id: shareable.id,
        name,
        number: seen.number,
        revision: name === null ? 0 : 1,
      }

      if (seen.team) {
        const moved = await names().updateOne(
          { _id: shareable.teamScope, revision: seen.team.revision },
          {
            $push: { entries: entry },
            $set: { nextNumber: seen.number + 1 },
            $inc: { revision: 1 },
          },
          { session },
        )

        if (!moved.matchedCount) throw changed()
      } else {
        await names().insertOne(
          { _id: shareable.teamScope, revision: 1, nextNumber: seen.number + 1, entries: [entry] },
          { session },
        )
      }
      // Its private number is retired with it: the private space's next number never goes back.
      // A rename the owner made meanwhile changes the name it would take, so it starts again.
      // The private space moves on even when it had no entry for it, created empty if need be,
      // so a rename that read it there before cannot name it there afterwards.
      if (seen.personal) {
        const pulled = await names().updateOne(
          { _id: shareable.personalScope, revision: seen.personal.revision },
          { $pull: { entries: { id: shareable.id } }, $inc: { revision: 1 } },
          { session },
        )

        if (!pulled.matchedCount) throw changed()
      } else if ((await moveSpace(shareable.personalScope, session)).matchedCount) throw changed()
    })
    if (gone) throw notFound()

    return c.json({ connectionId })
  })

  app.delete('/:connectionId', async (c) => {
    const teamId = normalizeId(c.get('teamId'))
    const { _id } = { _id: requestId(adapter.kind, c.req.param('connectionId')) }
    const request = await shareRequests().findOne({ _id, teamId })

    if (
      !request ||
      (c.get('teamRole') !== 'ADMINISTRATOR' && !same(request.requestedBy, c.get('userId')))
    ) {
      throw notFound()
    }
    await shareRequests().deleteOne({ _id, offer: request.offer })

    return c.body(null, 204)
  })

  app.post('/:connectionId/unshare', async (c) => {
    const teamId = c.get('teamId')
    const userId = c.get('userId')
    const connectionId = c.req.param('connectionId')
    const found = await adapter.sharedOne(teamId, connectionId)

    if (!found || (c.get('teamRole') !== 'ADMINISTRATOR' && !same(found.ownerId, userId))) {
      throw notFound()
    }
    let gone = false

    await adapter.locked(teamId, found.ownerId, async (session) => {
      gone = false
      // Its owner takes it back as a member; anyone else only while still an administrator.
      if (!same(found.ownerId, userId) && !(await administratorNow(teamId, userId, session))) {
        throw forbidden()
      }
      const shareable = await adapter.sharedOne(teamId, connectionId, session)

      if (!shareable) {
        gone = true

        return
      }
      await adapter.unshare(teamId, shareable, userId, session)
      await moveSpace(shareable.teamScope, session)
      await names().updateOne(
        { _id: shareable.teamScope },
        { $pull: { entries: { id: shareable.id } } },
        { session },
      )
    })
    if (gone) throw notFound()

    return c.body(null, 204)
  })

  return app
}
