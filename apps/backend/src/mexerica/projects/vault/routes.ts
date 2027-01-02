// The Vault page of a project (MEP-2945): each person reads and changes only which of their own items
// the project may use, and which of those the others who see it may use too (MEP-3041). Nobody else
// learns of a choice that is not shared, an administrator included.
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'
import { z } from 'zod'

import { isActiveTeamMember } from '@/lib/agent/devices/store'
import { AppError } from '@/lib/errors'
import { users } from '@/lib/identity/shared'
import { zv } from '@/lib/validate'
import { items as vaultItems } from '@/lib/vault'

import { takeBackKeys } from '../../cloud-work/keys'
import { keptByApp } from '../../vault-kept'
import { closeNoLongerAllowed } from '../../vault-openings/sweep'
import { PROJECT_ID } from '../schema'
import { readProject } from '../service'

import { audienceOf, sharedIn } from './shared'
import { changeChoice, choicesOf, chooseVaultItems } from './store'

import type { TeamAuthVariables } from '../route-env'
import type { ProjectDoc } from '../schema'
import type { ProjectDeps } from '../service'
import type { Audience } from './shared'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }

const param = zv('param', z.object({ projectId: z.string().regex(PROJECT_ID) }))
const choice = zv('json', z.object({ items: z.array(z.string().max(64)).max(1000) }).strict())

const key = zv(
  'json',
  z
    .object({
      item: z.string().max(64),
      /** `none` takes it out of the project; it stays in the Vault. */
      to: z.enum(['own', 'shared', 'none']),
      on: z.boolean(),
      /** Who the page said may use it: sharing is refused when that is no longer so. */
      audience: z.string().max(64).optional(),
    })
    .strict(),
)

async function ownItems(userId: string) {
  const docs = await vaultItems()
    .find({ userId }, { projection: { name: 1 } })
    .sort({ name: 1 })
    .toArray()

  return docs.filter((item) => !keptByApp(item.name))
}

async function namesOf(ids: string[]) {
  const docs = await users()
    .find({ _id: { $in: ids.map((id) => new ObjectId(id)) } }, { projection: { name: 1 } })
    .toArray()

  return new Map(docs.map((doc) => [doc._id.toHexString(), doc.name]))
}

/** What is shared: the person's own with who still waits for a yes, and others' that reach them. */
async function sharedView(project: ProjectDoc, userId: string, audience: Audience) {
  const seen = (await sharedIn(project)).filter(
    (one) => one.owner === userId || (one.on && one.reaches(userId)),
  )
  const [docs, names] = await Promise.all([
    vaultItems()
      .find({ _id: { $in: seen.map((one) => one.item) } }, { projection: { name: 1, userId: 1 } })
      .sort({ name: 1 })
      .toArray(),
    namesOf([...new Set([...seen.map((one) => one.owner), ...audience.people])]),
  ])

  return {
    audience: {
      team: audience.team,
      version: audience.version,
      people: audience.people.map((id) => names.get(id) ?? ''),
    },
    shared: docs.flatMap((doc) => {
      const one = seen.find(({ item, owner }) => item === doc._id && owner === doc.userId)

      if (!one || keptByApp(doc.name)) return []
      const mine = one.owner === userId

      return [
        {
          id: doc._id,
          name: doc.name,
          on: one.on,
          mine,
          ownerName: names.get(one.owner) ?? '',
          waiting: mine
            ? audience.people.filter((id) => !one.reaches(id)).map((id) => names.get(id) ?? '')
            : [],
        },
      ]
    }),
  }
}

async function view(project: ProjectDoc, userId: string) {
  const [row, items, audience] = await Promise.all([
    choicesOf(project, [userId]).then((rows) => rows.get(userId)),
    ownItems(userId),
    audienceOf(project),
  ])
  const before = row !== undefined && row.items === undefined
  const listed = new Set([...(row?.items ?? []), ...(row?.off ?? [])])

  return {
    before,
    ...(row?.opened ? { opened: true } : {}),
    items: items.map(({ _id, name }) => ({
      id: _id,
      name,
      on: before || (row?.items ?? []).includes(_id),
      ...(before || listed.has(_id) ? { added: true } : {}),
    })),
    ...(await sharedView(project, userId, audience)),
  }
}

type Change = { item: string; to: 'own' | 'shared' | 'none'; on: boolean; audience?: string }

async function placeKey(project: ProjectDoc, userId: string, { item, to, on, audience }: Change) {
  const [own, now] = await Promise.all([ownItems(userId), audienceOf(project)])
  const ids = own.map((one) => one._id)

  if (!ids.includes(item)) throw new AppError(404, 'not_found', 'Not found')
  if (to === 'shared' && audience !== undefined && audience !== now.version)
    throw new AppError(
      409,
      'vault_audience_changed',
      'Who sees this project changed. Check the list and share again.',
    )
  await changeChoice({ teamId: project.teamId, projectId: project._id, userId }, async (row) => {
    const [stands, shared] = await Promise.all([
      choicesOf(project, [userId]).then((rows) => rows.get(userId)),
      sharedIn(project),
    ])
    const was = row?.shared?.find(
      (one) => one.item === item && shared.some((s) => s.owner === userId && s.item === item),
    )
    const without = (list: string[]) => list.filter((id) => id !== item)
    const others = (row?.shared ?? []).filter((one) => one.item !== item)
    // Whoever had not chosen does so now: the rest goes on, for them alone.
    const items = without(stands ? (stands.items ?? ids) : [])
    const off = without(stands?.off ?? [])

    if (to === 'own')
      return {
        items: on ? [...items, item] : items,
        off: on ? off : [...off, item],
        shared: others,
      }
    if (to === 'none') return { items, off, shared: others }
    if (audience === undefined && !was)
      throw new AppError(409, 'vault_audience_changed', 'Say who may use it first')
    const agreed =
      audience === undefined
        ? was!
        : { item, at: new Date(), ...(now.team ? {} : { with: now.people }) }

    return { items, off, shared: [...others, { ...agreed, on }] }
  })
}

export function createVaultRoutes(live: ProjectDeps, on: () => boolean) {
  const app = new Hono<Env>()
  // Only the person signed in to an app: no token, their own included, since an agent may hold it.
  const seen = async (c: Context<Env>, projectId: string) => {
    if (!on() || !c.get('sessionId') || c.get('cliToken') || c.get('agentRun'))
      throw new AppError(404, 'not_found', 'Not found')
    const who = { teamId: c.get('teamId'), userId: c.get('userId'), role: c.get('teamRole') }

    return { ...who, project: await readProject(live, who, projectId) }
  }

  app.get('/:projectId/vault', param, async (c) => {
    const { project, userId } = await seen(c, c.req.valid('param').projectId)

    return c.json(await view(project, userId))
  })
  app.put('/:projectId/vault', param, choice, async (c) => {
    const { project, userId, teamId } = await seen(c, c.req.valid('param').projectId)
    const own = new Set((await ownItems(userId)).map((item) => item._id))
    const chosen = [...new Set(c.req.valid('json').items)].filter((id) => own.has(id))

    await chooseVaultItems({ teamId, projectId: project._id, userId }, chosen)
    await takeBackKeys({ userId }, { isMember: isActiveTeamMember })

    return c.json(await view(project, userId))
  })
  app.post('/:projectId/vault/keys', param, key, async (c) => {
    const { project, userId } = await seen(c, c.req.valid('param').projectId)
    const change = c.req.valid('json')

    await placeKey(project, userId, change)
    // Kept first, so what is opened from here on follows it; then what is open and no longer may be.
    const left = await closeNoLongerAllowed(change.item)

    await takeBackKeys({ userId }, { isMember: isActiveTeamMember })

    return c.json({ ...(await view(project, userId)), ...(left > 0 ? { closing: left } : {}) })
  })

  return app
}
