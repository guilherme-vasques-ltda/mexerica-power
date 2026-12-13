import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'

import { isParticipant } from '@/lib/agent/db/access'
import { getReadableConversation } from '@/lib/agent/db/conversations'
import { agentConversations } from '@/lib/agent/db/shared'
import { canReplyIn } from '@/lib/agent/devices/conversation-computer'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { changePlan, changeSchema, conflict, view } from './plan'

import type { Actor, TaskPlan } from './plan'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }
type Task = Pick<
  AgentConversation,
  | '_id'
  | 'sessionId'
  | 'userId'
  | 'teamId'
  | 'runtimeId'
  | 'participantIds'
  | 'kind'
  | 'external'
  | 'avatar'
  | 'archivedAt'
  | 'mexericaTaskPlan'
>

export function planFilter(task: Task, actor: Actor) {
  const absent = { $exists: false } as const

  return {
    _id: task._id,
    teamId: task.teamId,
    sessionId: task.sessionId,
    userId: task.userId,
    kind: absent,
    external: absent,
    archivedAt: absent,
    avatar: absent,
    ...(!actor.owner && { participantIds: actor.userId, runtimeId: task.runtimeId ?? absent }),
    ...(task.mexericaTaskPlan
      ? { 'mexericaTaskPlan.revision': task.mexericaTaskPlan.revision }
      : { mexericaTaskPlan: absent }),
  }
}

async function save(task: Task, actor: Actor, next: TaskPlan) {
  const result = await agentConversations().updateOne(planFilter(task, actor), {
    $set: { mexericaTaskPlan: next },
  })

  return result.matchedCount === 1
}

type Dependencies = {
  read: (sessionId: string, userId: string, teamId: string) => Promise<Task | null>
  canReply: typeof canReplyIn
  save: typeof save
}

async function load(c: Context<Env>, sessionId: string, deps: Dependencies) {
  const userId = c.get('userId')
  const teamId = c.get('teamId')
  const task = await deps.read(sessionId, userId, teamId)

  if (
    !task ||
    task.teamId !== teamId ||
    task.kind ||
    task.avatar !== undefined ||
    task.external ||
    task.archivedAt
  )
    throw new AppError(404, 'not_found', 'Task not found')
  const editing = c.get('teamRole') === 'EDITOR' || c.get('teamRole') === 'ADMINISTRATOR'
  const owner = editing && task.userId === userId
  const canSubmit =
    owner || (editing && isParticipant(task, userId) && (await deps.canReply(task, userId)))

  return { task, actor: { userId, owner, canSubmit } }
}

const session = zv('param', z.object({ sessionId: z.string().regex(/^[\w:-][\w.:-]{0,127}$/u) }))

/** Mounted after the team membership check. Retired plan endpoints stay read-only. */
export function createTaskPlanRoutes(
  deps: Dependencies = { read: getReadableConversation, canReply: canReplyIn, save },
) {
  const app = new Hono<Env>()

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store')
    if (
      !c.get('sessionId') ||
      c.get('agentRun') ||
      c.get('cliToken') ||
      c.get('previewConversationOwnerUserId')
    )
      throw new AppError(403, 'session_required', 'Sign in to the app to manage a task plan.')
    await next()
  })
  app.use('*', bodyLimit({ maxSize: 40_000 }))
  app.get('/:sessionId', session, async (c) => {
    const { task, actor } = await load(c, c.req.valid('param').sessionId, deps)

    return c.json(view(task.mexericaTaskPlan, actor))
  })
  app.post('/:sessionId', session, zv('json', changeSchema), async (c) => {
    const { task, actor } = await load(c, c.req.valid('param').sessionId, deps)
    const next = changePlan(task.mexericaTaskPlan, actor, c.req.valid('json'))

    if (!(await deps.save(task, actor, next))) conflict()

    return c.json(view(next, actor))
  })

  return app
}
