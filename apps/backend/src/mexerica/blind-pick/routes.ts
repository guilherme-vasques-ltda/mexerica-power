import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'

import { getReadableConversation } from '@/lib/agent/db/conversations'
import { agentMessages } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import {
  BLIND_PICK_MAX_CANDIDATE_TEXT,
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

type Env = {
  Variables: {
    userId: string
    teamId: string
    sessionId?: string
    agentRun?: unknown
    cliToken?: unknown
    previewConversationOwnerUserId?: string
  }
}
type ReadableTask = Pick<
  AgentConversation,
  'sessionId' | 'userId' | 'teamId' | 'title' | 'kind' | 'external' | 'avatar' | 'archivedAt'
>

export type BlindPickRouteDependencies = {
  readConversation: (
    sessionId: string,
    userId: string,
    teamId: string,
  ) => Promise<ReadableTask | null>
  loadLatestOutput: (sessionId: string, teamId: string, userId: string) => Promise<string | null>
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

export function extractAssistantPartsText(parts: unknown[]): string {
  return parts
    .map((part) => {
      if (!part || typeof part !== 'object') return ''
      const record = part as Record<string, unknown>

      return record.type === 'text' && typeof record.text === 'string' ? record.text : ''
    })
    .filter((chunk) => chunk.trim() !== '')
    .join('\n')
}

async function loadLatestOutput(
  sessionId: string,
  _teamId: string,
  ownerUserId: string,
): Promise<string | null> {
  const message = await agentMessages().findOne(
    { sessionId, userId: ownerUserId, role: 'assistant' },
    { sort: { createdAt: -1, index: -1 }, maxTimeMS: 500 },
  )

  if (!message) return null
  const text = extractAssistantPartsText(message.parts).trim()

  return text ? text.slice(0, BLIND_PICK_MAX_CANDIDATE_TEXT) : null
}

function resolveCandidateLabel(task: ReadableTask): string {
  const cleanTitle = task.title.trim()

  if (cleanTitle) return cleanTitle.slice(0, BLIND_PICK_MAX_LABEL)

  return task.sessionId.slice(0, BLIND_PICK_MAX_LABEL)
}

function boundCandidateOutput(raw: string | null): string {
  const trimmed = raw?.trim() ?? ''

  return trimmed.slice(0, BLIND_PICK_MAX_CANDIDATE_TEXT).trim()
}

const defaultDeps: BlindPickRouteDependencies = {
  readConversation: getReadableConversation,
  loadLatestOutput,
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
    const [firstId, secondId] = body.candidates

    if (firstId === secondId) {
      throw new AppError(
        400,
        'identical_candidates',
        'Choose two different attempts to compare blindly.',
      )
    }

    const [, firstTask, secondTask] = await Promise.all([
      requireReadableTask(deps, body.sourceSessionId, actor),
      requireReadableTask(deps, firstId, actor),
      requireReadableTask(deps, secondId, actor),
    ])

    const [firstRaw, secondRaw] = await Promise.all([
      deps.loadLatestOutput(firstTask.sessionId, actor.teamId, firstTask.userId),
      deps.loadLatestOutput(secondTask.sessionId, actor.teamId, secondTask.userId),
    ])
    const firstText = boundCandidateOutput(firstRaw)
    const secondText = boundCandidateOutput(secondRaw)

    if (!firstText || !secondText) {
      throw new AppError(
        400,
        'missing_candidate_output',
        'Both tasks must have an assistant response before comparing.',
      )
    }

    const doc = createBlindPick(
      actor,
      {
        sourceSessionId: body.sourceSessionId,
        promptSummary: body.promptSummary,
        candidates: [
          {
            sessionId: firstTask.sessionId,
            text: firstText,
            label: resolveCandidateLabel(firstTask),
          },
          {
            sessionId: secondTask.sessionId,
            text: secondText,
            label: resolveCandidateLabel(secondTask),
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
