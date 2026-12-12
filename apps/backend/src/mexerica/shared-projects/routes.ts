// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'
import { z } from 'zod'

import { db, withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { users } from '@/lib/identity/shared'
import { getTeamMembers, getTeamMembership } from '@/lib/identity/teams'
import { redactSecrets } from '@/lib/secrets/scan'
import { isTeamIdShape } from '@/lib/team-id'

import { json, parsed, personOnly } from '../bot-storage/http'

import { ensureProjectIndexes, sharedProjects } from './store'

import type { Grant, SharedProject } from './store'
import type { NuphosTeamDoc } from '@/lib/identity/shared'
import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'
import type { ClientSession } from 'mongodb'

type Env = { Variables: AuthVariables }
type Actor = { teamId: string; userId: string }

const id = z.string().regex(/^[a-f0-9]{24}$/)
const grant = z.object({ id, role: z.enum(['reader', 'editor']) }).strict()
const grants = z.array(grant).max(40)
const revision = z.number().int().positive().safe()
const content = z
  .object({
    name: z.string().trim().min(1).max(80),
    note: z.string().trim().max(800),
    decisions: z.array(z.string().trim().min(1).max(500)).max(24),
  })
  .strict()
const create = z.object({ content, grants }).strict()
const change = z.discriminatedUnion('action', [
  z.object({ action: z.literal('edit'), revision, content }).strict(),
  z.object({ action: z.literal('access'), revision, grants }).strict(),
  z.object({ action: z.literal('remove'), revision }).strict(),
])

function missing(): never {
  throw new AppError(404, 'not_found', 'Project not found')
}
function forbidden(): never {
  throw new AppError(403, 'project_forbidden', 'You cannot make this change')
}
function conflict(): never {
  throw new AppError(409, 'project_conflict', 'Project settings changed. Reopen to review them.')
}

async function enter(c: Context<Env>): Promise<Actor> {
  personOnly(c)
  c.header('Cache-Control', 'private, no-store')
  const teamId = c.req.param('teamId') ?? ''
  const userId = c.get('userId')

  if (!isTeamIdShape(teamId) || !(await getTeamMembership(userId, teamId))) return missing()

  return { teamId: teamId.toLowerCase(), userId }
}

function visible({ teamId, userId }: Actor) {
  return { teamId, $or: [{ ownerId: userId }, { 'grants.id': userId }] }
}

function summary(row: SharedProject, actor: Actor) {
  const role =
    row.ownerId === actor.userId ? 'owner' : row.grants.find((g) => g.id === actor.userId)?.role

  if (!role) return missing()

  return { id: row._id.toHexString(), name: row.name, role }
}

async function read(actor: Actor, key: string, session?: ClientSession) {
  if (!/^[a-f0-9]{24}$/.test(key)) return missing()
  const row = await sharedProjects().findOne(
    { _id: new ObjectId(key), ...visible(actor) },
    { session },
  )

  if (!row) return missing()

  return row
}

async function describe(actor: Actor, key: string) {
  const row = await read(actor, key)
  const info = summary(row, actor)

  return {
    ...info,
    note: row.note,
    decisions: row.decisions,
    revision: row.revision,
    ...(info.role === 'owner' ? { grants: row.grants } : {}),
  }
}

async function checkText(input: z.infer<typeof content>) {
  const privatePath = /(?:file:\/\/|\b[a-z]:[\\/]|~\/|\\\\[^\\\s]+\\)/i
  const root =
    /(?:^|[\s(`'"])\/(?:users|home|workspaces?|projects?|volumes|private|tmp|root|mnt|code)\//i
  const values = [input.name, input.note, ...input.decisions]
  const invalid = values.some(
    (value) =>
      /[\p{Cc}\p{Cf}]/u.test(value.replace(/[\t\n\r]/g, '')) ||
      privatePath.test(value) ||
      root.test(value),
  )
  const scans = await Promise.all(values.map((value) => redactSecrets(value)))

  if (invalid || /\p{Cc}/u.test(input.name) || scans.some((scan) => scan.matches.length))
    throw new AppError(
      400,
      'project_sensitive',
      'Keep credentials and local paths out of shared projects.',
    )
}

// A grant can target a row that was not visible to the departure transaction.
// Write the team before assigning permissions so either operation must retry
// on a concurrent membership change. A snapshot read alone permits write skew.
async function fence(
  actor: Actor,
  session: ClientSession,
  next: Grant[] = [],
  previous: Grant[] = [],
) {
  const ids = new Set([actor.userId])
  const seen = new Set([actor.userId])
  const prior = new Map(previous.map((g) => [g.id, g.role]))

  for (const g of next) {
    if (seen.has(g.id)) return forbidden()
    seen.add(g.id)
    // An inactive recipient cannot block revocation of a different grant.
    if (prior.get(g.id) !== g.role) ids.add(g.id)
  }
  const team = await db()
    .collection<NuphosTeamDoc & { sharedProjectFence?: ObjectId }>('teams')
    .findOneAndUpdate(
      { _id: new ObjectId(actor.teamId), deletedAt: { $exists: false } },
      { $set: { sharedProjectFence: new ObjectId() } },
      { session, projection: { members: 1 } },
    )
  const members = new Set(
    team?.members.filter((m) => !m.deletedAt).map((m) => m.userId.toHexString()),
  )

  if ([...ids].some((key) => !members.has(key))) return forbidden()
  const active = await users().countDocuments(
    { _id: { $in: [...ids].map((key) => new ObjectId(key)) }, deletedAt: { $exists: false } },
    { session },
  )

  if (active !== ids.size) return forbidden()
}

async function mutate(actor: Actor, key: string, input: z.infer<typeof change>) {
  if (input.action === 'edit') await checkText(input.content)
  await withTransaction(async (session) => {
    const row = await read(actor, key, session)
    const { role } = summary(row, actor)

    if (role !== 'owner' && (role !== 'editor' || input.action !== 'edit')) return forbidden()
    if (row.revision !== input.revision) return conflict()
    await fence(actor, session, input.action === 'access' ? input.grants : [], row.grants)
    const filter = { ...visible(actor), _id: row._id, revision: input.revision }

    if (input.action === 'remove') {
      if (!(await sharedProjects().deleteOne(filter, { session })).deletedCount) return conflict()

      return
    }
    const next = input.action === 'access' ? { grants: input.grants } : input.content
    const result = await sharedProjects().updateOne(
      filter,
      { $set: next, $inc: { revision: 1 } },
      { session },
    )

    if (!result.matchedCount) return conflict()
  })
}

export function createSharedProjectRoutes() {
  const app = new Hono<Env>()
  const base = '/teams/:teamId/shared-projects'

  app.get(base, async (c) => {
    const actor = await enter(c)
    const roster = await getTeamMembers(actor.teamId)

    if (!roster.some((p) => p.id === actor.userId)) return missing()
    const people = roster
      .filter((p) => p.id !== actor.userId)
      .map((p) => ({
        id: p.id,
        name: [p.name, p.username && `@${p.username}`].filter(Boolean).join(' ') || p.id,
      }))
    const rows = await sharedProjects()
      .find(visible(actor), { projection: { ownerId: 1, name: 1, grants: 1 } })
      .sort({ name: 1, _id: 1 })
      .toArray()

    return c.json({ items: rows.map((row) => summary(row, actor)), people })
  })
  app.get(`${base}/:id`, async (c) => c.json(await describe(await enter(c), c.req.param('id'))))
  app.post(base, async (c) => {
    const actor = await enter(c)
    const input = parsed(create, await json(c))
    const _id = new ObjectId()

    await checkText(input.content)
    await ensureProjectIndexes()
    await withTransaction(async (session) => {
      await fence(actor, session, input.grants)
      const owner = { teamId: actor.teamId, ownerId: actor.userId }

      if ((await sharedProjects().countDocuments(owner, { session, limit: 100 })) >= 100)
        throw new AppError(400, 'project_limit', 'Too many projects')
      await sharedProjects().insertOne(
        { _id, ...owner, ...input.content, grants: input.grants, revision: 1 },
        { session },
      )
    })

    return c.json(await describe(actor, _id.toHexString()), 201)
  })
  app.patch(`${base}/:id`, async (c) => {
    const actor = await enter(c)
    const key = c.req.param('id')
    const input = parsed(change, await json(c))

    await mutate(actor, key, input)

    return input.action === 'remove' ? c.json({ ok: true }) : c.json(await describe(actor, key))
  })

  return app
}
