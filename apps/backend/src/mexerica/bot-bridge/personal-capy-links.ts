// The person's own map from Capy projects and Captains to team projects (MEP-1940). Capy is only
// read; what is stored is ids, on their connection.
import { z } from 'zod'

import { mongo } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { canSeeProject } from '../projects/access'
import { projects } from '../projects/store'

import { readCapy } from './agent-clients'
import { personalCapyAccount } from './agents'
import { CAPY_LINK_LIMIT } from './personal-capy-link-write'
import { capyId, captainPage } from './personal-capy-schema'
import { captainGone, capyFailure, capyLost, capyView } from './personal-capy-view'
import { conflict, member } from './store'

import type { CapyLink } from './agents'
import type { operation } from './operations'
import type { Scope } from './store'
import type { ClientSession } from 'mongodb'

export { CAPY_LINK_LIMIT }
/** Captain pages read to follow a linked Capy project: 1,000 Captains. */
const PAGE_LIMIT = 10

export type CapyLinkOp = Extract<
  z.infer<typeof operation>,
  { kind: 'capy-tree' | 'capy-sources' | 'capy-link' }
>

type Account = NonNullable<Awaited<ReturnType<typeof personalCapyAccount>>>
/** The connection and the team projects this person sees, read together. */
export type LinkConnection = Account & { visible: ReadonlySet<string> }

const unavailable = () =>
  new AppError(404, 'bridge_unavailable', 'Vínculo ou conversa indisponível.')

export function capyLinks(
  scope: Scope,
  op: CapyLinkOp,
  checkSession: (session: ClientSession) => Promise<void>,
) {
  return runCapyLinks(op, () =>
    mongo.withSession({ snapshot: true }, async (session) => {
      await checkSession(session)
      await member(scope, session, false)
      const account = await personalCapyAccount(scope, session)

      if (!account) return null
      const found = await projects().find({ teamId: scope.teamId }, { session }).toArray()

      return {
        ...account,
        visible: new Set(
          found.filter((project) => canSeeProject(project, scope.userId)).map(({ _id }) => _id),
        ),
      }
    }),
  )
}

export async function runCapyLinks(
  op: CapyLinkOp,
  authorize: () => Promise<LinkConnection | null>,
  get = readCapy,
) {
  const account = await authorize()

  if (!account) {
    if (op.kind === 'capy-tree' && !op.revision) return { connected: false as const }
    throw capyLost('connection_changed')
  }
  if (op.revision !== undefined && op.revision !== account.revision)
    throw capyLost('connection_changed')
  const reauthorize = async () => {
    const fresh = await authorize()

    if (fresh?.revision !== account.revision) throw capyLost('connection_changed')

    return fresh
  }
  const run = async () => {
    if (op.kind === 'capy-tree') return tree(account, reauthorize, get)
    if (op.kind === 'capy-sources') return sources(account.open(), reauthorize, get)

    return link(op, account, reauthorize, get)
  }

  return run().catch((error: unknown) => {
    throw capyFailure(error)
  })
}

async function allCaptains(key: string, get: typeof readCapy) {
  const { opaque, live } = capyView(key, get)
  const rows: z.infer<typeof captainPage>['items'] = []
  let cursor: string | null = null

  for (let page = 0; page < PAGE_LIMIT; page++) {
    const query = new URLSearchParams({ limit: '100' })

    if (cursor) query.set('cursor', opaque(cursor))
    const data: z.infer<typeof captainPage> = captainPage.parse(
      await get(`/captains?${query.toString()}`, key),
    )

    rows.push(...data.items)
    cursor = data.cursor
    if (!cursor) break
  }

  return rows.filter(live)
}

const seen = (account: LinkConnection) =>
  account.links.filter((item) => account.visible.has(item.mexericaProject))

async function tree(
  account: LinkConnection,
  reauthorize: () => Promise<LinkConnection>,
  get: typeof readCapy,
) {
  const key = account.open()
  const view = capyView(key, get)
  const wanted = seen(account)
  const listed = wanted.some((item) => item.source === 'project') ? await allCaptains(key, get) : []
  const known = new Set(listed.map(({ id }) => id))
  const single = await Promise.all(
    wanted
      .filter((item) => item.source === 'captain' && !known.has(item.sourceId))
      .map((item) => view.readCaptain(item.sourceId)),
  )
  const fresh = await reauthorize()
  const links = seen(fresh)
  const destination = (source: CapyLink['source'], id: string | null) =>
    links.find((item) => item.source === source && item.sourceId === id)?.mexericaProject
  const rows = new Map(
    [...listed, ...single.flatMap((row) => row ?? [])].map((row) => [row.id, row]),
  )

  return {
    connected: true as const,
    revision: fresh.revision,
    links,
    // A Captain's own link wins over its Capy project's, so each is listed once.
    captains: [...rows.values()].flatMap((row) => {
      const mexericaProject =
        destination('captain', row.id) ?? destination('project', row.projectId)

      return mexericaProject ? [{ ...view.show(row), mexericaProject }] : []
    }),
  }
}

async function sources(
  key: string,
  reauthorize: () => Promise<LinkConnection>,
  get: typeof readCapy,
) {
  const view = capyView(key, get)
  const [list, captains] = await Promise.all([get('/projects', key), allCaptains(key, get)])
  const { items } = z
    .object({ items: z.array(z.object({ id: capyId, name: z.string() })) })
    .parse(list)

  await reauthorize()

  return {
    projects: items.map((item) => ({
      id: view.opaque(item.id),
      name: view.display(item.name, 80),
    })),
    captains: captains.map(view.show),
  }
}

async function link(
  op: Extract<CapyLinkOp, { kind: 'capy-link' }>,
  account: LinkConnection,
  reauthorize: () => Promise<LinkConnection>,
  get: typeof readCapy,
) {
  const { source, sourceId, mexericaProject } = op

  if (mexericaProject !== null) {
    if (!account.visible.has(mexericaProject)) throw unavailable()
    const key = account.open()
    const id = capyView(key, get).opaque(sourceId)
    const found = z
      .object({ id: capyId })
      .parse(
        source === 'captain'
          ? await get(`/captains/${id}`, key).catch(captainGone)
          : await get(`/projects/${id}`, key),
      )

    if (found.id !== sourceId) throw capyLost(source === 'captain' ? 'captain_gone' : undefined)
  }
  const fresh = await reauthorize()

  if (mexericaProject !== null) {
    if (!fresh.visible.has(mexericaProject)) throw unavailable()
    const listed = fresh.links.some((item) => item.source === source && item.sourceId === sourceId)

    if (!listed && fresh.links.length >= CAPY_LINK_LIMIT) throw conflict()
  }
  if (!(await fresh.save({ source, sourceId, mexericaProject }))) {
    // A replaced or removed key still reads as lost; otherwise the list filled up meanwhile.
    await reauthorize()
    throw conflict()
  }

  return { ok: true as const }
}
