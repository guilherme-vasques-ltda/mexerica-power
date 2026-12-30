// Workflows (MEP-1389), under the project routes: list, create, enable, remove, start runs and
// settle them. Only while the operator keeps Workflows on; a project the caller cannot see is 404.
import { Hono } from 'hono'

import { AppError } from '@/lib/errors'
import { config } from '@/config'
import { canEditProject } from '@/mexerica/projects/access'
import { readProject } from '@/mexerica/projects/service'
import { agentCallerOf } from '@/mexerica/trigger-guard'

import { saveWorkflowDraft } from './library'
import {
  canDecideOnRun,
  deleteWorkflow,
  getWorkflowRun,
  listProjectWorkflows,
  setWorkflowEnabled,
} from './management'
import { personQuestionRoutes, personQuestionSession } from './person-question-routes'
import { pilotQuestionRecipient } from './person-question-view'
import { presentLiveRun, presentWorkflow } from './present'
import { queueWaits } from './queue-capacity'
import { mayGuide, recover } from './recovery'
import { stoppedAutomations } from './repair/automation-resume'
import {
  createBody,
  decideBody,
  patchBody,
  project,
  recoverBody,
  run,
  startBody,
  workflow,
} from './route-schemas'
import { cancelRun, createWorkflow, decide, pauseRun, resumeRun, startRun } from './service'
import { workflowTemplates } from './templates'

import type { WorkflowRun } from './store'
import type { TeamAuthVariables } from '@/mexerica/projects/route-env'
import type { ProjectActor, ProjectDeps } from '@/mexerica/projects/service'
import type { Context } from 'hono'

type Env = { Variables: TeamAuthVariables }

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
    presentLiveRun(workflowRun, live.now(), {
      userId: c.get('userId'),
      canDecide: true,
      personQuestionHuman: Boolean(personQuestionSession(c)),
    })
  const app = new Hono<Env>()

  app.get('/:projectId/workflows', workflowOnly, project, async (c) => {
    const projectId = c.req.valid('param').projectId
    const { who, doc } = await visible(c, projectId)
    const viewer = {
      userId: who.userId,
      canDecide: canDecideOnRun(doc, who.userId, who.role),
      personQuestionHuman: Boolean(personQuestionSession(c)),
    }
    const now = live.now()
    const list = await listProjectWorkflows(who.teamId, projectId, now)
    const waits = await queueWaits(who.teamId, list)

    return c.json({
      library: 1,
      canEdit: canEditProject(doc, who.userId, who.role),
      workflows: list.workflows.map(presentWorkflow),
      runs: await Promise.all(
        list.runs.map(async (row) =>
          presentLiveRun(
            row,
            now,
            {
              ...viewer,
              canGuide: viewer.canDecide && row.failure ? await mayGuide(row, who.userId) : false,
            },
            waits.get(row._id.toHexString()),
          ),
        ),
      ),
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
    const { who, doc } = await visible(c, c.req.valid('param').projectId)
    const mayAskPerson = Boolean(
      personQuestionSession(c) &&
      canDecideOnRun(doc, who.userId, who.role) &&
      (await pilotQuestionRecipient(who.teamId, who.userId)),
    )

    const confirmationWait = config.mexericaWorkflowConfirmations

    return c.json({
      templates: workflowTemplates(
        config.mexericaWorkflowRepairs,
        confirmationWait,
        config.mexericaWorkflowReviewReturn,
        mayAskPerson,
      ),
      ...(confirmationWait ? { confirmationWait } : {}),
    })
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

    const body = c.req.valid('json')
    const now = live.now()

    return c.json(
      presentWorkflow(
        'enabled' in body
          ? await setWorkflowEnabled(
              who.teamId,
              projectId,
              workflowId,
              body.enabled,
              now,
              body.expectedRevision,
            )
          : await saveWorkflowDraft(who.teamId, projectId, workflowId, who.userId, body, now),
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
      const { input, automationId, confirmationRequest, expectedRevision } = c.req.valid('json')

      return c.json(
        await present(
          c,
          await startRun(
            {
              teamId: who.teamId,
              projectId,
              workflowId,
              startedBy: who.userId,
              expectedRevision,
              ...(input === undefined ? {} : { input }),
              ...(confirmationRequest === undefined ? {} : { confirmationRequest }),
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

    const { decision, version, guidance } = c.req.valid('json')

    await runInProject(c, projectId, runId)

    return c.json(
      await present(
        c,
        await decide(who.teamId, runId, who.userId, decision, true, live.now(), {
          ...agentCallerOf(c as never),
          ...(version === undefined ? {} : { version }),
          ...(guidance === undefined ? {} : { guidance }),
        }),
      ),
    )
  })
  app.post('/:projectId/workflows/runs/:runId/pause', workflowOnly, run, async (c) => {
    const { projectId, runId } = c.req.valid('param')
    const who = await decideable(c, projectId)

    await runInProject(c, projectId, runId)

    return c.json(await present(c, await pauseRun(who.teamId, runId, live.now(), who.userId)))
  })
  app.post('/:projectId/workflows/runs/:runId/resume', workflowOnly, run, async (c) => {
    const { projectId, runId } = c.req.valid('param')
    const who = await decideable(c, projectId)

    await runInProject(c, projectId, runId)

    return c.json(await present(c, await resumeRun(who.teamId, runId, live.now(), who.userId)))
  })
  app.post(
    '/:projectId/workflows/runs/:runId/recover',
    workflowOnly,
    run,
    recoverBody,
    async (c) => {
      const { projectId, runId } = c.req.valid('param')
      const who = await decideable(c, projectId)

      await runInProject(c, projectId, runId)

      return c.json(
        await present(
          c,
          await recover(who.teamId, runId, who.userId, c.req.valid('json'), live.now()),
        ),
      )
    },
  )
  app.post('/:projectId/workflows/runs/:runId/cancel', workflowOnly, run, async (c) => {
    const { projectId, runId } = c.req.valid('param')
    const who = await decideable(c, projectId)

    await runInProject(c, projectId, runId)

    return c.json(await present(c, await cancelRun(who.teamId, runId, live.now(), who.userId)))
  })

  app.route('/', personQuestionRoutes(on, live.now))

  return app
}
