// Person-only routes, deliberately outside the native automation permission API.
import { createHmac } from 'node:crypto'

import { Hono } from 'hono'
import { MongoServerError, ObjectId } from 'mongodb'
import { z } from 'zod'

import { config } from '@/config'
import { agentTriggers, triggerConfigRevisionFilter } from '@/lib/agent/trigger-db'
import { withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { teams, users } from '@/lib/identity/shared'
import { zv } from '@/lib/validate'

import { fenceRow } from '../team-data/fence'
import { agentCallerOf } from '../trigger-guard'

import {
  activeAccountFilter,
  activePersonalOwner,
  isCurrentGrant,
  ownedPersonalTrigger,
  personalContext,
} from './personal-context'
import { scopeChoices, scopeExists } from './personal-data'
import {
  displayPersonalRoutine,
  listPersonalReadManagement,
  presentPersonalRoutine,
} from './personal-presentation'
import { READ_AREAS, personalReadScope } from './personal-scope'
import { openedPersonalResult } from './personal-sealing'
import {
  personalGrants,
  privatePersonalReport,
  privatePersonalRun,
  revokePersonalGrants,
  writePersonalGrant,
} from './personal-store'

import type { ReadScope } from './personal-scope'
import type { PersonalContext } from './personal-context'
import type { PermissionScope } from './store'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { Context } from 'hono'

type ReadOwner = Omit<PermissionScope, 'triggerId'>
type Env = { Variables: TeamAuthVariables & { personalOwner: ReadOwner } }
const id = z.string().regex(/^[a-f\d]{24}$/u)
const triggerParam = z.object({ triggerId: id })
const reviewInput = z.object({ scope: personalReadScope, basis: z.string().length(64) }).strict()
const confirmationInput = reviewInput.extend({
  receipt: z.string().length(64),
  version: z.guid().nullable(),
  until: z.number().int(),
})
const reviewMs = 5 * 60_000
const notFound = () => new AppError(404, 'not_found', 'Automation read access not found')
const changed = () =>
  new AppError(409, 'personal_read_changed', 'This access changed. Reload and review it again.')

async function signedInOwner(c: Context<Env>) {
  const owner = { teamId: c.get('teamId'), userId: c.get('userId') }

  if (
    !c.get('sessionId') ||
    c.get('cliToken') ||
    c.get('reservedObserver') !== undefined ||
    agentCallerOf(c as never).agentCaller ||
    !(await activePersonalOwner(owner))
  )
    throw notFound()
  c.header('Cache-Control', 'private, no-store')

  return owner
}

async function owned(c: Context<Env>, triggerId: string) {
  const owner = { ...c.get('personalOwner'), triggerId }
  const trigger = await ownedPersonalTrigger(owner)

  if (!trigger) throw notFound()

  return { owner, trigger }
}

function previewReceipt(
  context: PersonalContext,
  scope: ReadScope,
  version: string | null,
  until: number,
) {
  return createHmac('sha256', config.auth.jwtSecret ?? '')
    .update(JSON.stringify([context.basis, displayPersonalRoutine(context), scope, version, until]))
    .digest('hex')
}

async function checkedContext(owner: PermissionScope, basis: string, scope: ReadScope) {
  const context = await personalContext(owner)

  if (!context || context.basis !== basis || !context.areas.includes(scope.area)) throw changed()
  if (!scopeExists(scope, await scopeChoices(context.dataOwner, [scope.area]))) throw changed()

  return context
}

export function createPersonalReadRoutes() {
  const app = new Hono<Env>()

  app.use('*', async (c, next) => {
    c.set('personalOwner', await signedInOwner(c))
    await next()
  })

  app.get('/', async (c) => {
    const owner = c.get('personalOwner')
    return c.json(await listPersonalReadManagement(owner))
  })

  app.get('/:triggerId', zv('param', triggerParam), async (c) => {
    const { owner, trigger } = await owned(c, c.req.valid('param').triggerId)
    return c.json(await presentPersonalRoutine(owner, trigger.personalReads === true))
  })

  app.post('/:triggerId/preview', zv('param', triggerParam), zv('json', reviewInput), async (c) => {
    const { owner } = await owned(c, c.req.valid('param').triggerId)
    const { scope, basis } = c.req.valid('json')
    const context = await checkedContext(owner, basis, scope)
    const version =
      (await personalGrants(owner)).find(({ target }) => target === scope.area)?.version ?? null
    const until = Date.now() + reviewMs

    return c.json({ version, until, receipt: previewReceipt(context, scope, version, until) })
  })

  app.post('/:triggerId', zv('param', triggerParam), zv('json', confirmationInput), async (c) => {
    const { owner } = await owned(c, c.req.valid('param').triggerId)
    const { basis, scope, receipt, version, until } = c.req.valid('json')
    let saved = false

    try {
      await withTransaction(async (session) => {
        saved = false
        const live = await checkedContext(owner, basis, scope)

        if (until <= Date.now() || receipt !== previewReceipt(live, scope, version, until))
          throw changed()
        if (!(await fenceRow(users(), activeAccountFilter(owner.userId), session))) throw changed()
        if (
          !(await fenceRow(
            teams(),
            {
              _id: new ObjectId(owner.teamId),
              deletedAt: { $exists: false },
              members: {
                $elemMatch: { userId: new ObjectId(owner.userId), deletedAt: { $exists: false } },
              },
            },
            session,
          ))
        )
          throw changed()
        if (
          !(await fenceRow(
            agentTriggers(),
            {
              _id: live.trigger._id,
              enabled: true,
              ...triggerConfigRevisionFilter(live.trigger.configRevision ?? 0),
            },
            session,
          ))
        )
          throw changed()
        saved = await writePersonalGrant(
          owner,
          scope,
          {
            basis,
            botId: live.bot.sessionId,
            sessionId: live.sessionId,
          },
          version,
          session,
        )
        if (!saved) throw changed()
        await agentTriggers().updateOne(
          { _id: live.trigger._id },
          { $set: { personalReads: true } },
          { session },
        )
      })
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000) throw changed()
      throw error
    }
    if (!saved) throw changed()

    return c.json({ ok: true })
  })

  app.post('/:triggerId/ordinary', zv('param', triggerParam), async (c) => {
    const { owner, trigger } = await owned(c, c.req.valid('param').triggerId)

    await withTransaction(async (session) => {
      const update = await agentTriggers().updateOne(
        {
          _id: trigger._id,
          userId: owner.userId,
          teamId: owner.teamId,
          ...triggerConfigRevisionFilter(trigger.configRevision ?? 0),
        },
        { $unset: { personalReads: '' }, $inc: { configRevision: 1 } },
        { session },
      )

      if (update.matchedCount !== 1) throw changed()
      await revokePersonalGrants(owner, undefined, session)
    })

    return c.json({ ok: true })
  })

  app.delete('/', async (c) => {
    await revokePersonalGrants(c.get('personalOwner'))

    return c.json({ ok: true })
  })

  app.delete('/:triggerId', zv('param', triggerParam), async (c) => {
    await revokePersonalGrants((await owned(c, c.req.valid('param').triggerId)).owner)

    return c.json({ ok: true })
  })

  app.delete(
    '/:triggerId/area/:area',
    zv('param', triggerParam.extend({ area: z.enum(READ_AREAS) })),
    async (c) => {
      const { triggerId, area } = c.req.valid('param')

      await revokePersonalGrants((await owned(c, triggerId)).owner, area)

      return c.json({ ok: true })
    },
  )

  app.get(
    '/:triggerId/result/:resultId',
    zv('param', triggerParam.extend({ resultId: id })),
    async (c) => {
      const { triggerId, resultId } = c.req.valid('param')
      const { owner } = await owned(c, triggerId)
      const result = new ObjectId(resultId)
      const [row, report] = await Promise.all([
        privatePersonalRun(owner, result),
        privatePersonalReport(owner, result),
      ])

      if (!row || !report) throw notFound()
      const context = await personalContext(owner)
      const versions = (await personalGrants(owner))
        .filter((grant) => isCurrentGrant(grant, context))
        .map(({ version }) => version)

      if (!context || !row.versions.every((version) => versions.includes(version))) throw changed()
      const text = openedPersonalResult(resultId, report.answer)

      if (!text) throw notFound()

      return c.json({ text })
    },
  )

  return app
}
