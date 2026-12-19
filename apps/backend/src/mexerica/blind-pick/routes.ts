import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'

import { getReadableConversation } from '@/lib/agent/db/conversations'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import {
  BLIND_PICK_MAX_LABEL,
  blindPickView,
  createBlindPick,
  createBlindPickSchema,
  pickBlindOption,
  pickBlindOptionSchema,
} from './blind-pick'
import { commitBlindPick, findBlindPickById, insertBlindPick, listBlindPicks } from './store'

import type { BlindPickActor, BlindPickDoc } from './blind-pick'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { TeamAuthVariables } from '@/middleware/auth'

type Env = { Variables: TeamAuthVariables }
type ReadableTask = Pick<
  AgentConversation,
  'sessionId' | 'teamId' | 'title' | 'kind' | 'external' | 'avatar' | 'archivedAt'
>

export type BlindPickRouteDependencies = {
  readConversation: (
    sessionId: string,
    userId: string,
    teamId: string,
  ) => Promise<ReadableTask | null>
  insert: (doc: BlindPickDoc) => Promise<void>
  findById: (actor: BlindPickActor, id: string) => Promise<BlindPickDoc | null>
  list: (actor: BlindPickActor, sourceSessionId?: string, limit?: number) => Promise<BlindPickDoc[]>
  commit: (actor: BlindPickActor, doc: BlindPickDoc) => Promise<boolean>
  now: () => Date
  flip?: () => 0 | 1
}

const SESSION_ID = z.string().regex(/^[\w:-][\w.:-]{0,127}$/u)
const idParam = zv('param', z.object({ id: z.string().regex(/^[\w-]{1,64}$/u) }))
const listQuery = zv(
  'query',
  z.object({
    sourceSessionId: SESSION_ID.optional(),
    limit: z.coerce.number().int().min(1).max(50).optional(),
  }),
)

function isEligibleTask(task: ReadableTask | null, teamId: string): task is ReadableTask {
  return (
    task?.teamId === teamId &&
    !task.kind &&
    task.avatar === undefined &&
    !task.external &&
    !task.archivedAt
  )
}

async function requireReadableTask(
  deps: BlindPickRouteDependencies,
  sessionId: string,
  actor: BlindPickActor,
): Promise<ReadableTask> {
  const task = await deps.readConversation(sessionId, actor.userId, actor.teamId)

  if (!isEligibleTask(task, actor.teamId)) {
    throw new AppError(404, 'not_found', 'Task not found')
  }

  return task
}

function resolveCandidateLabel(provided: string | undefined, task: ReadableTask): string {
  const cleanProvided = provided?.trim()

  if (cleanProvided) return cleanProvided.slice(0, BLIND_PICK_MAX_LABEL)
  const cleanTitle = task.title.trim()

  if (cleanTitle) return cleanTitle.slice(0, BLIND_PICK_MAX_LABEL)

  return task.sessionId.slice(0, BLIND_PICK_MAX_LABEL)
}

const defaultDeps: BlindPickRouteDependencies = {
  readConversation: getReadableConversation,
  insert: insertBlindPick,
  findById: findBlindPickById,
  list: listBlindPicks,
  commit: commitBlindPick,
  now: () => new Date(),
}

/** Mounted under `/teams/:teamId/mexerica-blind-picks` after team membership check. */
export function createBlindPickRoutes(deps: BlindPickRouteDependencies = defaultDeps) {
  const app = new Hono<Env>()

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store')
    if (
      !c.get('sessionId') ||
      c.get('agentRun') ||
      c.get('cliToken') ||
      c.get('previewConversationOwnerUserId')
    ) {
      throw new AppError(403, 'session_required', 'Sign in to the app to compare attempts.')
    }
    await next()
  })
  app.use('*', bodyLimit({ maxSize: 100_000 }))

  app.get('/', listQuery, async (c) => {
    const actor = { teamId: c.get('teamId'), userId: c.get('userId') }
    const { sourceSessionId, limit } = c.req.valid('query')
    const docs = await deps.list(actor, sourceSessionId, limit)

    return c.json({ items: docs.map(blindPickView) })
  })

  app.get('/:id', idParam, async (c) => {
    const actor = { teamId: c.get('teamId'), userId: c.get('userId') }
    const doc = await deps.findById(actor, c.req.valid('param').id)

    if (!doc) throw new AppError(404, 'not_found', 'Blind comparison not found')

    return c.json(blindPickView(doc))
  })

  app.post('/', zv('json', createBlindPickSchema), async (c) => {
    const actor = { teamId: c.get('teamId'), userId: c.get('userId') }
    const body = c.req.valid('json')

    if (body.candidates[0].sessionId === body.candidates[1].sessionId) {
      throw new AppError(
        400,
        'identical_candidates',
        'Choose two different attempts to compare blindly.',
      )
    }

    const [, firstTask, secondTask] = await Promise.all([
      requireReadableTask(deps, body.sourceSessionId, actor),
      requireReadableTask(deps, body.candidates[0].sessionId, actor),
      requireReadableTask(deps, body.candidates[1].sessionId, actor),
    ])

    const doc = createBlindPick(
      actor,
      {
        sourceSessionId: body.sourceSessionId,
        promptSummary: body.promptSummary,
        candidates: [
          {
            sessionId: firstTask.sessionId,
            text: body.candidates[0].text,
            label: resolveCandidateLabel(body.candidates[0].label, firstTask),
          },
          {
            sessionId: secondTask.sessionId,
            text: body.candidates[1].text,
            label: resolveCandidateLabel(body.candidates[1].label, secondTask),
          },
        ],
      },
      deps.now(),
      deps.flip?.(),
    )

    await deps.insert(doc)

    return c.json(blindPickView(doc), 201)
  })

  app.post('/:id/pick', idParam, zv('json', pickBlindOptionSchema), async (c) => {
    const actor = { teamId: c.get('teamId'), userId: c.get('userId') }
    const doc = await deps.findById(actor, c.req.valid('param').id)

    if (!doc) throw new AppError(404, 'not_found', 'Blind comparison not found')
    const next = pickBlindOption(doc, c.req.valid('json'), deps.now())

    if (!(await deps.commit(actor, next))) {
      throw new AppError(
        409,
        'blind_pick_closed',
        'This blind comparison has already been decided.',
      )
    }

    return c.json(blindPickView(next))
  })

  return app
}
