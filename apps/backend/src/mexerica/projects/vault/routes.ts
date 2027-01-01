// The Vault page of a project (MEP-2945): each person reads and changes only which of their own items
// the project may use. Nobody else learns that a choice exists, an administrator included.
import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'
import { items as vaultItems } from '@/lib/vault'

import { keptByApp } from '../../vault-kept'
import { PROJECT_ID } from '../schema'
import { readProject } from '../service'

import { choicesOf, chooseVaultItems } from './store'

import type { TeamAuthVariables } from '../route-env'
import type { ProjectDoc } from '../schema'
import type { ProjectDeps } from '../service'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }

const param = zv('param', z.object({ projectId: z.string().regex(PROJECT_ID) }))
const choice = zv('json', z.object({ items: z.array(z.string().max(64)).max(1000) }).strict())

async function ownItems(userId: string) {
  const docs = await vaultItems()
    .find({ userId }, { projection: { name: 1 } })
    .sort({ name: 1 })
    .toArray()

  return docs.filter((item) => !keptByApp(item.name))
}

async function view(project: ProjectDoc, userId: string) {
  const [row, items] = await Promise.all([
    choicesOf(project, [userId]).then((rows) => rows.get(userId)),
    ownItems(userId),
  ])
  const before = row !== undefined && row.items === undefined

  return {
    before,
    ...(row?.opened ? { opened: true } : {}),
    items: items.map(({ _id, name }) => ({
      id: _id,
      name,
      on: before || (row?.items ?? []).includes(_id),
    })),
  }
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

    return c.json(await view(project, userId))
  })

  return app
}
