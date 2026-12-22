// Workflows (MEP-1389), under the project routes: list, create, enable, remove, start runs and
// settle them. Only while the operator keeps Workflows on; a project the caller cannot see is 404.
import { Hono } from 'hono'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { config } from '@/config'
import { zv } from '@/lib/validate'
import { canEditProject } from '@/mexerica/projects/access'
import { PROJECT_ID } from '@/mexerica/projects/schema'
import { readProject } from '@/mexerica/projects/service'
import { sanitizeScheduledGateForRead } from '@/mexerica/scheduled-gate'
import { agentCallerOf } from '@/mexerica/trigger-guard'

import { cancelledStageView } from './cancel'
import {
  canDecideOnRun,
  deleteWorkflow,
  getWorkflowRun,
  listProjectWorkflows,
  setWorkflowEnabled,
} from './management'
import {
  MAX_ATTEMPTS_PER_STAGE,
  MAX_CONCURRENT_RUNS,
  MAX_INPUT,
  MAX_NAME,
  MAX_SESSION,
  MAX_STAGES,
  MAX_TOKENS_PER_RUN,
} from './policy'
import { stoppedAutomations } from './repair/automation-resume'
import { isRepairPrivate, repairView } from './repair/view'
import { cancelRun, createWorkflow, decide, pauseRun, resumeRun, startRun } from './service'
import { workflowTemplates } from './templates'

import type { StageDef, WorkflowDefinition } from './policy'
import type { WorkflowRun } from './store'
import type { TeamAuthVariables } from '@/mexerica/projects/route-env'
import type { ProjectActor, ProjectDeps } from '@/mexerica/projects/service'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }

const WORKFLOW_ID = /^[a-f0-9]{24}$/iu

const project = zv('param', z.object({ projectId: z.string().regex(PROJECT_ID) }))
const workflow = zv(
  'param',
  z.object({ projectId: z.string().regex(PROJECT_ID), workflowId: z.string().regex(WORKFLOW_ID) }),
)
const run = zv(
  'param',
  z.object({ projectId: z.string().regex(PROJECT_ID), runId: z.string().regex(WORKFLOW_ID) }),
)

const createBody = zv(
  'json',
  z
    .object({
      name: z.string().trim().min(1).max(MAX_NAME),
      sessionId: z.string().trim().min(1).max(MAX_SESSION),
      stages: z.array(z.unknown()).min(1).max(MAX_STAGES),
      maxConcurrentRuns: z.number().int().min(1).max(MAX_CONCURRENT_RUNS).optional(),
      maxAttemptsPerStage: z.number().int().min(1).max(MAX_ATTEMPTS_PER_STAGE).optional(),
      maxTokensPerRun: z.number().int().min(1).max(MAX_TOKENS_PER_RUN).optional(),
      enabled: z.boolean().optional(),
    })
    .strict(),
)
const patchBody = zv('json', z.object({ enabled: z.boolean() }).strict())
const startBody = zv(
  'json',
  z
    .object({
      input: z.string().max(MAX_INPUT).optional(),
      automationId: z.string().regex(WORKFLOW_ID).optional(),
    })
    .strict(),
)
const decideBody = zv(
  'json',
  z
    .object({
      decision: z.enum(['approve', 'reject', 'cancel', 'undo', 'keep']),
      version: z.number().int().min(0).optional(),
    })
    .strict(),
)

function presentStage(stage: StageDef) {
  return stage.kind === 'gate_check'
    ? { ...stage, gate: sanitizeScheduledGateForRead(stage.gate) }
    : { ...stage }
}

function presentWorkflow(definition: WorkflowDefinition) {
  return {
    id: definition._id.toHexString(),
    projectId: definition.projectId,
    name: definition.name,
    sessionId: definition.sessionId,
    createdBy: definition.createdBy,
    enabled: definition.enabled,
    revision: definition.revision,
    maxConcurrentRuns: definition.maxConcurrentRuns,
    maxAttemptsPerStage: definition.maxAttemptsPerStage,
    maxTokensPerRun: definition.maxTokensPerRun ?? null,
    stages: definition.stages.map(presentStage),
    createdAt: definition.createdAt.toISOString(),
    updatedAt: definition.updatedAt.toISOString(),
  }
}

function presentRun(workflowRun: WorkflowRun, now: Date, viewerId: string) {
  const hidden = isRepairPrivate(workflowRun, viewerId)

  return {
    id: workflowRun._id.toHexString(),
    projectId: workflowRun.projectId,
    workflowId: workflowRun.workflowId.toHexString(),
    status: workflowRun.status,
    stageIndex: workflowRun.stageIndex,
    attempt: workflowRun.attempt,
    input: hidden ? null : (workflowRun.input ?? null),
    lastOutput: hidden ? null : (workflowRun.lastOutput ?? null),
    lastVerdict: hidden ? null : (workflowRun.lastVerdict ?? null),
    tokens: workflowRun.tokens,
    reason: workflowRun.reason ?? null,
    cancelledStage: cancelledStageView(workflowRun.cancelledStage, now),
    repair: repairView(workflowRun, viewerId),
    queuedAt: workflowRun.queuedAt.toISOString(),
    stageStartedAt: workflowRun.stageStartedAt.toISOString(),
    stageDeadlineAt: workflowRun.stageDeadlineAt?.toISOString() ?? null,
    endedAt: workflowRun.endedAt?.toISOString() ?? null,
    createdAt: workflowRun.createdAt.toISOString(),
    updatedAt: workflowRun.updatedAt.toISOString(),
  }
}

const actor = (c: Context<Env>): ProjectActor => ({
  teamId: c.get('teamId'),
  userId: c.get('userId'),
  role: c.get('teamRole'),
})

export function createWorkflowRoutes(live: ProjectDeps, on: () => boolean) {
  const workflowOnly = async (_c: Context<Env>, next: () => Promise<void>) => {
    if (!on()) throw new AppError(404, 'not_found', 'Not found')
    await next()
  }
  const visible = async (c: Context<Env>, projectId: string) => {
    const who = actor(c)
    const doc = await readProject(live, who, projectId)

    return { who, doc }
  }
  const editable = async (c: Context<Env>, projectId: string) => {
    const { who, doc } = await visible(c, projectId)

    if (!canEditProject(doc, who.userId, who.role))
      throw new AppError(403, 'forbidden', 'You cannot change this project')

    return who
  }
  const decideable = async (c: Context<Env>, projectId: string) => {
    const { who, doc } = await visible(c, projectId)

    if (!canDecideOnRun(doc, who.userId, who.role))
      throw new AppError(403, 'forbidden', 'You cannot act on this workflow run')

    return who
  }
  const runInProject = async (c: Context<Env>, projectId: string, runId: string) => {
    const workflowRun = await getWorkflowRun(c.get('teamId'), runId)

    if (workflowRun.projectId !== projectId) throw new AppError(404, 'not_found', 'Run not found')

    return workflowRun
  }
  const present = (c: Context<Env>, workflowRun: WorkflowRun) =>
    presentRun(workflowRun, live.now(), c.get('userId'))
  const app = new Hono<Env>()

  app.get('/:projectId/workflows', workflowOnly, project, async (c) => {
    const projectId = c.req.valid('param').projectId
    const { who } = await visible(c, projectId)
    const now = live.now()
    const list = await listProjectWorkflows(who.teamId, projectId, now)

    return c.json({
      workflows: list.workflows.map(presentWorkflow),
      runs: list.runs.map((row) => presentRun(row, now, who.userId)),
    })
  })
  app.post('/:projectId/workflows', workflowOnly, project, createBody, async (c) => {
    const projectId = c.req.valid('param').projectId
    const who = await editable(c, projectId)

    return c.json(
      presentWorkflow(
        await createWorkflow(who.teamId, projectId, who.userId, c.req.valid('json'), live.now()),
      ),
      201,
    )
  })
  app.get('/:projectId/workflows/workflow-templates', workflowOnly, project, async (c) => {
    await visible(c, c.req.valid('param').projectId)

    return c.json({ templates: workflowTemplates(config.mexericaWorkflowRepairs) })
  })
  app.get('/:projectId/workflows/stopped-automations', workflowOnly, project, async (c) => {
    const projectId = c.req.valid('param').projectId
    const { who } = await visible(c, projectId)
    const found = await stoppedAutomations({ ...who, projectId }, live.now())

    return c.json({
      automations: found.map((row) => ({
        id: row.id,
        name: row.name,
        failures: row.failures,
        stoppedAt: row.stoppedAt?.toISOString() ?? null,
      })),
    })
  })
  app.patch('/:projectId/workflows/:workflowId', workflowOnly, workflow, patchBody, async (c) => {
    const { projectId, workflowId } = c.req.valid('param')
    const who = await editable(c, projectId)

    return c.json(
      presentWorkflow(
        await setWorkflowEnabled(
          who.teamId,
          projectId,
          workflowId,
          c.req.valid('json').enabled,
          live.now(),
        ),
      ),
    )
  })
  app.delete('/:projectId/workflows/:workflowId', workflowOnly, workflow, async (c) => {
    const { projectId, workflowId } = c.req.valid('param')
    const who = await editable(c, projectId)

    await deleteWorkflow(who.teamId, projectId, workflowId)

    return c.body(null, 204)
  })
  app.post(
    '/:projectId/workflows/:workflowId/runs',
    workflowOnly,
    workflow,
    startBody,
    async (c) => {
      const { projectId, workflowId } = c.req.valid('param')
      const who = await decideable(c, projectId)
      const { input, automationId } = c.req.valid('json')

      return c.json(
        present(
          c,
          await startRun(
            {
              teamId: who.teamId,
              projectId,
              workflowId,
              startedBy: who.userId,
              trigger: { kind: 'manual' },
              ...(input === undefined ? {} : { input }),
              ...(automationId === undefined ? {} : { automationId }),
            },
            live.now(),
          ),
        ),
        201,
      )
    },
  )
  app.post('/:projectId/workflows/runs/:runId/decide', workflowOnly, run, decideBody, async (c) => {
    const { projectId, runId } = c.req.valid('param')
    const who = await decideable(c, projectId)

    const { decision, version } = c.req.valid('json')

    await runInProject(c, projectId, runId)

    return c.json(
      present(
        c,
        await decide(who.teamId, runId, who.userId, decision, true, live.now(), {
          ...agentCallerOf(c as never),
          ...(version === undefined ? {} : { version }),
        }),
      ),
    )
  })
  app.post('/:projectId/workflows/runs/:runId/pause', workflowOnly, run, async (c) => {
    const { projectId, runId } = c.req.valid('param')
    const who = await decideable(c, projectId)

    await runInProject(c, projectId, runId)

    return c.json(present(c, await pauseRun(who.teamId, runId, live.now(), who.userId)))
  })
  app.post('/:projectId/workflows/runs/:runId/resume', workflowOnly, run, async (c) => {
    const { projectId, runId } = c.req.valid('param')
    const who = await decideable(c, projectId)

    await runInProject(c, projectId, runId)

    return c.json(present(c, await resumeRun(who.teamId, runId, live.now(), who.userId)))
  })
  app.post('/:projectId/workflows/runs/:runId/cancel', workflowOnly, run, async (c) => {
    const { projectId, runId } = c.req.valid('param')
    const who = await decideable(c, projectId)

    await runInProject(c, projectId, runId)

    return c.json(present(c, await cancelRun(who.teamId, runId, live.now(), who.userId)))
  })

  return app
}
