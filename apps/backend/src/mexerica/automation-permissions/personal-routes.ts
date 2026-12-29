// Person-only routes, deliberately outside the native automation permission API.
import { Hono } from 'hono'
import { MongoServerError, ObjectId } from 'mongodb'
import { z } from 'zod'

import { agentTriggers, triggerConfigRevisionFilter } from '@/lib/agent/trigger-db'
import { changedBy, writeTrigger } from '@/lib/agent/trigger-history'
import { AppError } from '@/lib/errors'
import { teams, users } from '@/lib/identity/shared'
import { zv } from '@/lib/validate'

import { fenceRow } from '../team-data/fence'
import { agentCallerOf } from '../trigger-guard'

import {
  activeAccountFilter,
  activePersonalOwner,
  currentPersonalGrants,
  ownedPersonalTrigger,
  personalContext,
} from './personal-context'
import { listPersonalReadManagement, presentPersonalRoutine } from './personal-presentation'
import {
  checkedContext,
  confirmationInput,
  previewReceipt,
  reviewInput,
  reviewMs,
  changed,
} from './personal-review'
import { READ_AREAS } from './personal-scope'
import { openedPersonalResult } from './personal-sealing'
import {
  personalGrants,
  privatePersonalReport,
  privatePersonalRun,
  revokePersonalGrants,
  writePersonalGrant,
} from './personal-store'

import type { PermissionScope } from './store'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'
import type { Context } from 'hono'

type ReadOwner = Omit<PermissionScope, 'triggerId'>
type Env = { Variables: TeamAuthVariables & { personalOwner: ReadOwner } }
const id = z.string().regex(/^[a-f\d]{24}$/u)
const triggerParam = z.object({ triggerId: id })
const notFound = () => new AppError(404, 'not_found', 'Automation read access not found')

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

    return c.json(await presentPersonalRoutine(owner, trigger))
  })

  app.post('/:triggerId/preview', zv('param', triggerParam), zv('json', reviewInput), async (c) => {
    const { owner } = await owned(c, c.req.valid('param').triggerId)
    const input = c.req.valid('json')
    const { scope, creation } = input
    const context = await checkedContext(owner, input)
    const version =
      (await personalGrants(owner)).find(({ target }) => target === scope.area)?.version ?? null
    const until = Date.now() + reviewMs

    return c.json({
      version,
      until,
      receipt: previewReceipt(context, scope, creation, version, until),
    })
  })

  app.post('/:triggerId', zv('param', triggerParam), zv('json', confirmationInput), async (c) => {
    const { owner } = await owned(c, c.req.valid('param').triggerId)
    const input = c.req.valid('json')
    const { basis, scope, creation, receipt, version, until, editorRevision } = input
    const { trigger: before } = await checkedContext(owner, input)
    const revision = before.personalReads ? editorRevision : editorRevision + 1
    const after = before.personalReads
      ? before
      : { ...before, personalReads: true as const, configRevision: revision, updatedAt: new Date() }

    try {
      await writeTrigger({ before, after, by: changedBy(owner.userId) }, async (session) => {
        const live = await checkedContext(owner, input)

        if (
          until <= Date.now() ||
          receipt !== previewReceipt(live, scope, creation, version, until)
        )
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
        const saved = await writePersonalGrant(
          owner,
          scope,
          {
            basis,
            creation,
            botId: live.bot.sessionId,
            sessionId: live.sessionId,
          },
          version,
          session,
        )

        if (!saved) throw changed()

        if (!live.trigger.personalReads) {
          await agentTriggers().updateOne(
            { _id: live.trigger._id },
            {
              $set: { personalReads: true, updatedAt: after.updatedAt },
              $inc: { configRevision: 1 },
            },
            { session },
          )
        }

        return true
      })
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000) throw changed()
      throw error
    }

    return c.json({ ok: true, revision })
  })

  app.post(
    '/:triggerId/ordinary',
    zv('param', triggerParam),
    zv('json', z.object({ editorRevision: z.int().nonnegative() }).strict()),
    async (c) => {
      const { owner, trigger } = await owned(c, c.req.valid('param').triggerId)
      const { editorRevision } = c.req.valid('json')

      if (!trigger.personalReads || (trigger.configRevision ?? 0) !== editorRevision)
        throw changed()
      const after = { ...trigger, configRevision: editorRevision + 1, updatedAt: new Date() }

      delete after.personalReads
      const resumed = await writeTrigger(
        { before: trigger, after, by: changedBy(owner.userId) },
        async (session) => {
          const update = await agentTriggers().updateOne(
            {
              _id: trigger._id,
              userId: owner.userId,
              teamId: owner.teamId,
              personalReads: true,
              ...triggerConfigRevisionFilter(editorRevision),
            },
            {
              $unset: { personalReads: '' },
              $set: { updatedAt: after.updatedAt },
              $inc: { configRevision: 1 },
            },
            { session },
          )

          if (update.matchedCount !== 1) return false
          await revokePersonalGrants(owner, undefined, session)

          return true
        },
      )

      if (!resumed) throw changed()

      return c.json({ ok: true, revision: editorRevision + 1 })
    },
  )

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
      const versions = (await currentPersonalGrants(await personalGrants(owner), context)).map(
        ({ version }) => version,
      )

      if (!context || !row.versions.every((version) => versions.includes(version))) throw changed()
      const text = openedPersonalResult(resultId, report.answer)

      if (!text) throw notFound()

      return c.json({ text })
    },
  )

  return app
}
