// Public links of the Drive (MEP-2214): anyone with the address opens the item, without signing in.
// Only a person makes or turns one off, never a Bot, and nothing inside a Bot's space gets one.
import { z } from 'zod'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'

import { json, parsed, personOnly } from '../bot-storage/http'
import { sharedFolder } from '../bot-storage/names'
import { storageFiles, storageSpaces } from '../bot-storage/store'

import { actorFor, denied, permissions } from './access'
import { allowedDocuments, documentsIn, folderExists } from './folders'
import { listPublicLinkInventory } from './public-link-inventory'
import { insertLink, publicLinks } from './public-link-store'
import { documents } from './storage'

import type { SpaceAccess } from '../bot-storage/access'
import type { StorageSpace } from '../bot-storage/types'
import type { PublicLink, PublicLinkKind } from './public-link-store'
import type { AuthVariables } from '@/lib/identity/request-variables'
import type { Context, Hono } from 'hono'

type Env = { Variables: AuthVariables }

const linkBody = z
  .object({ kind: z.enum(['file', 'document', 'folder']), item: z.string().min(1).max(1024) })
  .strict()

export function publicLinkUrl(token: string) {
  const base = config.agent.publicBackendUrl ?? config.auth.publicBaseUrl

  return `${base.replace(/\/$/u, '')}/mexerica-storage/public/${token}`
}

const liveFile = (space: StorageSpace, id: string) =>
  storageFiles().findOne({
    _id: id,
    spaceId: space._id,
    trashedAt: { $exists: false },
    state: { $in: ['ready', 'unavailable'] },
  })

const liveDocument = (space: StorageSpace, id: string) =>
  documents().findOne(
    { ...documentsIn(space), _id: id },
    { projection: { history: 0, comments: 0 } },
  )

/** The item as it is now; null once it is in the trash, archived or gone. */
export async function linkedItem(space: StorageSpace, kind: PublicLinkKind, item: string) {
  if (kind === 'file') {
    const file = await liveFile(space, item)

    return file && { kind, file }
  }
  if (kind === 'document') {
    const row = await liveDocument(space, item)

    return row && { kind, row }
  }

  return (await folderExists(space, item)) ? { kind, folder: item } : null
}

async function publicSpaceActive(space: StorageSpace) {
  if (space.kind === 'personal' || space.kind === 'team') return true
  if (space.kind !== 'group') return false

  return Boolean(
    await agentConversations().findOne(
      {
        teamId: space.teamId,
        sessionId: space.ref,
        archivedAt: { $exists: false },
        external: { $exists: false },
      },
      { projection: { _id: 1 } },
    ),
  )
}

/** What an address opens now, or null. It stops working when who made it leaves the team. */
export async function openPublicLink(token: string) {
  const link = await publicLinks().findOne({ token })
  const space = link && (await storageSpaces().findOne({ _id: link.spaceId, teamId: link.teamId }))

  if (!space || !(await publicSpaceActive(space))) return null
  if (!(await getTeamMembership(link.createdBy, link.teamId))) return null
  const target = await linkedItem(space, link.kind, link.item)

  return target && { space, target }
}

function missing(): never {
  throw new AppError(404, 'not_found', 'Item not found')
}

/** Files and folders follow who may change the space; a document, who manages it. */
function rightsOf({ space, userId, write }: SpaceAccess) {
  let check: ReturnType<typeof permissions> | undefined

  return async ({ kind, item }: Pick<PublicLink, 'kind' | 'item'>) => {
    if (kind !== 'document') return write
    const row = await liveDocument(space, item)

    if (!row) return write
    check ??= permissions(await actorFor(space.teamId, userId))

    return (await check(row))?.canManage === true
  }
}

const controls = ({ _id, token }: PublicLink, may: boolean) => ({
  // Who may not change the item sees that it is public, but neither copies nor turns off the link.
  ...(may ? { id: _id, url: publicLinkUrl(token) } : {}),
})

const view = (link: PublicLink, may: boolean) => ({
  kind: link.kind,
  item: link.item,
  ...controls(link, may),
})

async function inventory(access: SpaceAccess) {
  const { space } = access

  if (!(await publicSpaceActive(space))) return []
  const links = await publicLinks().find({ teamId: space.teamId, spaceId: space._id }).toArray()
  const members = new Map<string, ReturnType<typeof getTeamMembership>>()

  for (const { createdBy } of links) {
    if (!members.has(createdBy)) members.set(createdBy, getTeamMembership(createdBy, space.teamId))
  }
  const active = await Promise.all(
    links.map(async (link) => ((await members.get(link.createdBy)) ? link : null)),
  )

  return listPublicLinkInventory(
    access,
    active.filter((link) => link !== null),
    controls,
  )
}

export function registerPublicLinks(
  app: Hono<Env>,
  prefix: string,
  open: (c: Context<Env>) => Promise<SpaceAccess>,
  ready: () => unknown,
) {
  const base = `${prefix}/mexerica-storage/links`
  const enter = async (c: Context<Env>) => {
    ready()
    personOnly(c)
    c.header('Cache-Control', 'private, no-store')

    return open(c)
  }

  app.get(base, async (c) => {
    const access = await enter(c)

    if (c.req.query('inventory') === 'true') return c.json({ items: await inventory(access) })
    const may = rightsOf(access)
    const rows = await publicLinks().find({ spaceId: access.space._id }).toArray()

    return c.json({ links: await Promise.all(rows.map(async (row) => view(row, await may(row)))) })
  })

  app.post(base, async (c) => {
    const access = await enter(c)
    const { space, userId } = access
    const { kind, item: asked } = parsed(linkBody, await json(c))
    const item = kind === 'folder' ? (sharedFolder(asked) ?? missing()) : asked

    if (!(await linkedItem(space, kind, item))) return missing()
    if (!(await rightsOf(access)({ kind, item }))) return denied()
    // The folder shows its documents too, so each has to be one the person may make public.
    if (kind === 'folder') await allowedDocuments(access, item, 'canManage')
    const link = await insertLink(
      { teamId: space.teamId, spaceId: space._id, kind, item, createdBy: userId },
      space.kind === 'personal' && kind !== 'file',
    )

    // Removed while the link was being made: restoring it later must not bring the link back.
    if (!(await linkedItem(space, kind, item))) {
      await publicLinks().deleteOne({ _id: link._id })

      return missing()
    }

    return c.json({ link: view(link, true) }, 201)
  })

  app.delete(`${base}/:linkId`, async (c) => {
    const access = await enter(c)
    const link = await publicLinks().findOne({
      _id: c.req.param('linkId') ?? '',
      spaceId: access.space._id,
    })

    if (link && !(await rightsOf(access)(link))) return denied()
    if (link) await publicLinks().deleteOne({ _id: link._id })

    return c.json({ ok: true })
  })
}
