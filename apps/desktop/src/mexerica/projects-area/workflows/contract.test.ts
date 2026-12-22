import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  DEFAULT_CONCURRENT_RUNS,
  isOpenRun,
  isWorkflowsOperation,
  WORKFLOW_LIMITS,
  workflowsRequest,
} from './contract.ts'
import {
  parseWorkflow,
  parseWorkflowList,
  parseWorkflowRun,
  parseWorkflowTemplates,
} from './parse.ts'

import type { Workflow, WorkflowDraft, WorkflowRun, WorkflowsOperation } from './contract.ts'

const team = 'team-1'
const projectId = '00000000-0000-4000-8000-000000000001'
const workflowId = '0123456789abcdef01234567'
const runId = 'fedcba9876543210fedcba98'
const base = `/teams/${team}/mexerica-projects/${projectId}/workflows`
const create = (value: unknown) =>
  workflowsRequest(team, { kind: 'createWorkflow', projectId, draft: value } as never)

const agentStage = {
  key: 'build',
  title: 'Build',
  kind: 'agent_step' as const,
  timeoutMinutes: 60,
  instructions: 'Do the work',
}
const approvalStage = {
  key: 'approve',
  title: 'Approve',
  kind: 'human_approval' as const,
  timeoutMinutes: 1_440,
  prompt: 'Approve the change?',
}
const notifyStage = {
  key: 'announce',
  title: 'Announce',
  kind: 'notify' as const,
  timeoutMinutes: 5,
  message: 'Done.',
}
const draft: WorkflowDraft = {
  name: '  Ship it  ',
  sessionId: ' session-a ',
  stages: [agentStage, approvalStage, notifyStage],
  maxConcurrentRuns: 2,
  maxAttemptsPerStage: 3,
}
const workflow: Workflow = {
  id: workflowId,
  projectId,
  name: 'Ship it',
  sessionId: 'session-a',
  createdBy: 'ana',
  enabled: true,
  revision: 1,
  maxConcurrentRuns: 2,
  maxAttemptsPerStage: 3,
  maxTokensPerRun: null,
  stages: [agentStage, approvalStage, notifyStage],
  createdAt: '2026-12-20T12:00:00.000Z',
  updatedAt: '2026-12-20T12:00:00.000Z',
}
const run: WorkflowRun = {
  id: runId,
  projectId,
  workflowId,
  status: 'waiting_approval',
  stageIndex: 1,
  attempt: 0,
  input: null,
  lastOutput: 'Built.',
  lastVerdict: {
    recordedAt: '2026-12-20T12:05:00.000Z',
    parse: 'ok',
    outcome: 'OPEN',
    items: [{ item: 'PR-1', state: 'OPEN', reason: 'waiting for checks' }],
    changes: [{ item: 'PR-1', from: null, to: 'OPEN', kind: 'added' }],
  },
  tokens: 120,
  reason: null,
  queuedAt: '2026-12-20T12:00:00.000Z',
  stageStartedAt: '2026-12-20T12:01:00.000Z',
  stageDeadlineAt: '2026-12-21T12:01:00.000Z',
  endedAt: null,
  createdAt: '2026-12-20T12:00:00.000Z',
  updatedAt: '2026-12-20T12:05:00.000Z',
}

test('workflow operations are the routes the server mounts, per team', () => {
  assert.deepEqual(workflowsRequest(team, { kind: 'workflows', projectId }), {
    method: 'GET',
    path: base,
  })
  assert.deepEqual(workflowsRequest(team, { kind: 'workflowTemplates', projectId }), {
    method: 'GET',
    path: `${base}/workflow-templates`,
  })
  assert.deepEqual(workflowsRequest(team, { kind: 'createWorkflow', projectId, draft }), {
    method: 'POST',
    path: base,
    body: {
      name: 'Ship it',
      sessionId: 'session-a',
      stages: draft.stages,
      maxConcurrentRuns: 2,
      maxAttemptsPerStage: 3,
    },
  })
  assert.deepEqual(
    workflowsRequest(team, {
      kind: 'setWorkflowEnabled',
      projectId,
      workflowId,
      enabled: false,
    }),
    { method: 'PATCH', path: `${base}/${workflowId}`, body: { enabled: false } },
  )
  assert.deepEqual(workflowsRequest(team, { kind: 'removeWorkflow', projectId, workflowId }), {
    method: 'DELETE',
    path: `${base}/${workflowId}`,
  })
  assert.deepEqual(workflowsRequest(team, { kind: 'startWorkflowRun', projectId, workflowId }), {
    method: 'POST',
    path: `${base}/${workflowId}/runs`,
    body: {},
  })
  assert.deepEqual(
    workflowsRequest(team, {
      kind: 'startWorkflowRun',
      projectId,
      workflowId,
      input: 'Nightly',
    }),
    { method: 'POST', path: `${base}/${workflowId}/runs`, body: { input: 'Nightly' } },
  )
  for (const decision of ['approve', 'reject'] as const)
    assert.deepEqual(
      workflowsRequest(team, { kind: 'decideWorkflowRun', projectId, runId, decision }),
      {
        method: 'POST',
        path: `${base}/runs/${runId}/decide`,
        body: { decision },
      },
    )
  for (const [kind, action] of [
    ['pauseWorkflowRun', 'pause'],
    ['resumeWorkflowRun', 'resume'],
    ['cancelWorkflowRun', 'cancel'],
  ] as const)
    assert.deepEqual(workflowsRequest(team, { kind, projectId, runId }), {
      method: 'POST',
      path: `${base}/runs/${runId}/${action}`,
    })
  assert.equal(isWorkflowsOperation({ kind: 'workflows', projectId }), true)
  assert.equal(isWorkflowsOperation({ kind: 'capabilities' }), false)
  assert.equal(isWorkflowsOperation(null), false)
  assert.equal(DEFAULT_CONCURRENT_RUNS, 2)
})

test('nothing but what the contract allows crosses to a workflow route', () => {
  assert.throws(() => workflowsRequest('../x', { kind: 'workflows', projectId }))
  assert.throws(() => workflowsRequest(team, { kind: 'workflows', projectId: '../x' }))
  assert.throws(() =>
    workflowsRequest(team, { kind: 'removeWorkflow', projectId, workflowId: 'x' }),
  )
  assert.throws(() => workflowsRequest(team, { kind: 'other' } as never))
  assert.throws(() => workflowsRequest(team, null as never))
  assert.throws(() => create({ ...draft, name: '   ' }))
  assert.throws(() => create({ ...draft, name: 'x'.repeat(WORKFLOW_LIMITS.name + 1) }))
  assert.throws(() => create({ ...draft, sessionId: '' }))
  assert.throws(() => create({ ...draft, stages: [] }))
  assert.throws(() => create({ ...draft, stages: [{ ...agentStage, instructions: '' }] }))
  assert.throws(() => create({ ...draft, stages: [{ ...agentStage, key: 'Bad Key' }] }))
  assert.throws(() => create({ ...draft, stages: [{ ...approvalStage, prompt: '' }] }))
  assert.throws(() => create({ ...draft, stages: [{ ...notifyStage, message: '' }] }))
  assert.throws(() => create({ ...draft, maxConcurrentRuns: 11 }))
  assert.throws(() => create({ ...draft, maxAttemptsPerStage: 0 }))
  assert.throws(() =>
    workflowsRequest(team, {
      kind: 'setWorkflowEnabled',
      projectId,
      workflowId,
      enabled: 'yes' as never,
    }),
  )
  assert.throws(() =>
    workflowsRequest(team, {
      kind: 'decideWorkflowRun',
      projectId,
      runId,
      decision: 'cancel' as never,
    }),
  )
})

test('every workflow route the app asks for is one the server declares', async () => {
  const declared = JSON.parse(
    await readFile(
      new URL('../../../../../backend/src/routes/route-access.json', import.meta.url),
      'utf8',
    ),
  ) as Record<string, string>
  const ops: WorkflowsOperation[] = [
    { kind: 'workflows', projectId },
    { kind: 'workflowTemplates', projectId },
    { kind: 'createWorkflow', projectId, draft },
    { kind: 'setWorkflowEnabled', projectId, workflowId, enabled: true },
    { kind: 'removeWorkflow', projectId, workflowId },
    { kind: 'startWorkflowRun', projectId, workflowId },
    { kind: 'decideWorkflowRun', projectId, runId, decision: 'approve' },
    { kind: 'pauseWorkflowRun', projectId, runId },
    { kind: 'resumeWorkflowRun', projectId, runId },
    { kind: 'cancelWorkflowRun', projectId, runId },
  ]

  for (const op of ops) {
    const { method, path } = workflowsRequest(team, op)
    const target = path
      .replace(`/teams/${team}/`, '/teams/:teamId/')
      .replace(`/${workflowId}`, '/:workflowId')
      .replace(`/${runId}`, '/:runId')
      .replace(`/${projectId}`, '/:projectId')
    const route = `${method} ${target}`

    assert.ok(route in declared, route)
  }
})

test('a workflow and its runs read back and unknown fields are ignored', () => {
  assert.deepEqual(parseWorkflow({ ...workflow, future: true }), workflow)
  assert.equal(parseWorkflow({ ...workflow, id: 'bad' }), null)
  assert.equal(parseWorkflow({ ...workflow, stages: [] }), null)
  assert.equal(parseWorkflow({ ...workflow, enabled: 'yes' }), null)
  assert.deepEqual(parseWorkflowRun({ ...run, future: true }), run)
  assert.equal(
    parseWorkflowRun({ ...run, cancelledStage: 'may_finish' })?.cancelledStage,
    'may_finish',
  )
  assert.deepEqual(parseWorkflowRun({ ...run, cancelledStage: null }), run)
  assert.deepEqual(parseWorkflowRun({ ...run, cancelledStage: 'from-the-future' }), run)
  assert.equal(parseWorkflowRun({ ...run, stageIndex: -1 }), null)
  assert.equal(parseWorkflowRun({ ...run, status: 'paused|run' }), null)
  assert.equal(parseWorkflowRun({ ...run, lastVerdict: { parse: 'bad' } }), null)
  assert.deepEqual(parseWorkflowList({ workflows: [workflow], runs: [run], extra: 1 }), {
    workflows: [workflow],
    runs: [run],
  })
  const mixed = parseWorkflowList({
    workflows: [workflow, { ...workflow, id: 'bad' }],
    runs: [run, { ...run, workflowId: 'bad' }],
  })

  assert.deepEqual(mixed, { workflows: [workflow], runs: [run] })
  assert.deepEqual(parseWorkflowList(null), { workflows: [], runs: [] })
  assert.equal(isOpenRun('waiting_approval'), true)
  assert.equal(isOpenRun('completed'), false)
})

test('starter templates keep only well-formed stages', () => {
  const template = {
    id: 'incident-triage',
    title: 'Triage an incident',
    stages: [
      { key: 'triage', title: 'Triage', kind: 'agent_step', timeoutMinutes: 30 },
      { key: 'approve', title: 'Approve', kind: 'human_approval', timeoutMinutes: 720 },
    ],
  }

  assert.deepEqual(parseWorkflowTemplates({ templates: [template] }), [template])
  assert.deepEqual(
    parseWorkflowTemplates({
      templates: [
        template,
        { ...template, stages: [] },
        { ...template, id: 'x', stages: [{ key: 'a' }] },
      ],
    }),
    [template],
  )
  assert.deepEqual(parseWorkflowTemplates(null), [])
})
