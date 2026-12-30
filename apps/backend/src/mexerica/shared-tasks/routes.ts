import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { ObjectId } from 'mongodb'
import { z } from 'zod'

import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { authenticateSession } from '@/lib/identity/auth'
import { zv } from '@/lib/validate'
import { metricsRegistry } from '@/otel/metrics'

import { absent, taskAccess, taskAudience } from './access'
import { questionValue } from './person-question'
import { taskDetail, taskList, taskRecipients } from './reads'
import { changeSharedTask, createSharedTask, seeSharedTask } from './store'

import type { TeamAuthVariables } from '@/middleware/auth'
import type { ConversationTeamAuthVariables } from '@/routes/teams/conversation-auth'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables & ConversationTeamAuthVariables }

const objectId = z.string().regex(/^[a-f0-9]{24}$/u)
const id = zv('param', z.object({ id: objectId }))
const revision = z.number().int().min(1).max(100)
const key = z.guid()
const text = z.strictObject({
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(1_000),
})
const create = text.extend({ assigneeId: objectId, joinedAt: z.string().datetime(), key })
const change = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('answer'), revision, key, answer: questionValue }),
  z.strictObject({ action: z.literal('edit'), revision, key, text }),
  z.strictObject({ action: z.enum(['start', 'complete', 'cancel']), revision, key }),
])

function actor(c: Context<Env>) {
  return { teamId: new ObjectId(c.get('teamId')), userId: new ObjectId(c.get('userId')) }
}

function human(c: Context<Env>) {
  if (
    !c.get('sessionId') ||
    c.get('cliToken') ||
    c.get('agentRun') ||
    c.get('conversationAgent') ||
    c.get('previewConversationOwnerUserId')
  )
    throw new AppError(403, 'session_required', 'Sign in to the app to use shared tasks')
}

export function createSharedTaskRoutes(revalidate = authenticateSession) {
  const app = new Hono<Env>()

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store')
    if (!config.mexericaSharedTasks.read) throw absent()
    human(c)
    taskAudience(actor(c))
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && !config.mexericaSharedTasks.write)
      throw absent()
    await next()
  })
  app.use('*', async (c, next) => {
    await next()
    if (c.res.status < 400) return
    const conflict = c.error instanceof AppError && c.error.code === 'shared_task_conflict'

    metricsRegistry().sharedTaskFailures.add(1, { outcome: conflict ? 'conflict' : 'error' })
  })
  app.use('*', bodyLimit({ maxSize: 8_192 }))

  async function confirmSession(c: Context<Env>) {
    const participant = actor(c)

    taskAudience(participant)
    const fresh = await revalidate(c.get('authToken'))

    if (
      !fresh?.sessionId ||
      fresh.sessionId !== c.get('sessionId') ||
      fresh.user.id !== c.get('userId')
    )
      throw absent()

    return { ...participant, sessionId: fresh.sessionId }
  }

  app.get('/capability', async (c) => {
    await confirmSession(c)
    const { team } = await taskAccess(actor(c))

    return c.json({
      version: 1,
      read: true,
      write: config.mexericaSharedTasks.write,
      teamName: team.name,
    })
  })
  app.get('/recipients', async (c) => {
    const recipients = await taskRecipients(actor(c), () => confirmSession(c))

    return c.json({ recipients })
  })
  app.get('/', async (c) => {
    return c.json({ items: await taskList(actor(c), () => confirmSession(c)) })
  })
  app.get('/:id', id, async (c) => {
    return c.json(
      await taskDetail(actor(c), new ObjectId(c.req.valid('param').id), () => confirmSession(c)),
    )
  })
  app.post('/', zv('json', create), async (c) => {
    const receipt = await createSharedTask(await confirmSession(c), c.req.valid('json'))

    const task = await taskDetail(actor(c), receipt.id, () => confirmSession(c))

    return c.json({ receipt: { id: task.id, revision: receipt.revision }, task })
  })
  app.post('/:id/change', id, zv('json', change), async (c) => {
    const receipt = await changeSharedTask(
      await confirmSession(c),
      new ObjectId(c.req.valid('param').id),
      c.req.valid('json'),
    )

    const task = await taskDetail(actor(c), receipt.id, () => confirmSession(c))

    return c.json({ receipt: { id: task.id, revision: receipt.revision }, task })
  })
  app.post('/:id/seen', id, zv('json', z.strictObject({ version: revision })), async (c) => {
    const taskId = new ObjectId(c.req.valid('param').id)

    await seeSharedTask(await confirmSession(c), taskId, c.req.valid('json').version)

    return c.json(await taskDetail(actor(c), taskId, () => confirmSession(c)))
  })

  return app
}
