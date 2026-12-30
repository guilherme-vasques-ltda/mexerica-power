import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { isOpenRun, isWorkflowsOperation, WORKFLOW_LIMITS, workflowsRequest } from './contract.ts'
import { parseRepair, parseStoppedAutomations } from './parse-repair.ts'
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
const automationId = 'abcdefabcdefabcdefabcdef'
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
const repairStage = {
  key: 'resume',
  title: 'Turn on',
  kind: 'repair_action' as const,
  timeoutMinutes: 5,
  action: 'automation_resume' as const,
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
      expectedRevision: 3,
    }),
    {
      method: 'POST',
      path: `${base}/${workflowId}/runs`,
      body: { input: 'Nightly', expectedRevision: 3 },
    },
  )
  for (const expectedRevision of [0, -1, 1.1, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() =>
      workflowsRequest(team, {
        kind: 'startWorkflowRun',
        projectId,
        workflowId,
        expectedRevision,
      }),
    )
  }
  assert.deepEqual(workflowsRequest(team, { kind: 'stoppedAutomations', projectId }), {
    method: 'GET',
    path: `${base}/stopped-automations`,
  })
  assert.deepEqual(
    workflowsRequest(team, { kind: 'startWorkflowRun', projectId, workflowId, automationId }),
    { method: 'POST', path: `${base}/${workflowId}/runs`, body: { automationId } },
  )
  assert.deepEqual(
    workflowsRequest(team, {
      kind: 'decideWorkflowRun',
      projectId,
      runId,
      decision: 'approve',
      version: 4,
    }),
    {
      method: 'POST',
      path: `${base}/runs/${runId}/decide`,
      body: { decision: 'approve', version: 4 },
    },
  )
  for (const decision of ['approve', 'reject', 'undo', 'keep'] as const)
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
  assert.throws(() =>
    workflowsRequest(team, {
      kind: 'decideWorkflowRun',
      projectId,
      runId,
      decision: 'approve',
      version: -1,
    }),
  )
  assert.throws(() =>
    workflowsRequest(team, {
      kind: 'startWorkflowRun',
      projectId,
      workflowId,
      automationId: '../x',
    }),
  )
  assert.throws(() => create({ ...draft, stages: [{ ...repairStage, action: 'delete_all' }] }))
  assert.throws(() => create({ ...draft, stages: [{ ...agentStage, kind: 'unknown' }] }))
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
    { kind: 'stoppedAutomations', projectId },
    { kind: 'decideWorkflowRun', projectId, runId, decision: 'approve' },
    { kind: 'recoverWorkflowRun', projectId, runId, choice: 'skip', version: 1 },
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
  assert.equal(isOpenRun('waiting_approval'), true)
  assert.equal(isOpenRun('completed'), false)
})

test('only invalid workflows count toward an incomplete list', () => {
  assert.deepEqual(parseWorkflowList({ workflows: [workflow], runs: [run], extra: 1 }), {
    workflows: [workflow],
    runs: [run],
    unreadableWorkflows: 0,
  })
  const unreadable = { ...workflow, id: 'bad', name: 'Discarded workflow' }
  const mixed = parseWorkflowList({
    workflows: [workflow, unreadable],
    runs: [run, { ...run, workflowId: 'bad' }],
  })

  assert.deepEqual(mixed, { workflows: [workflow], runs: [run], unreadableWorkflows: 1 })
  assert.deepEqual(parseWorkflowList({ workflows: [unreadable, null], runs: [] }), {
    workflows: [],
    runs: [],
    unreadableWorkflows: 2,
  })
  assert.deepEqual(parseWorkflowList({ workflows: [], runs: [false] }), {
    workflows: [],
    runs: [],
    unreadableWorkflows: 0,
  })
})

test('a response without a workflow array cannot establish that the project is empty', () => {
  for (const value of [null, { runs: [] }, { workflows: {}, runs: [] }])
    assert.equal(parseWorkflowList(value), null)
})

test('a repair reads back, and what only a newer server knows never breaks the page', () => {
  const step = {
    stageKey: 'resume',
    phase: 'awaiting',
    preview: { version: 4, name: 'Relatório', failures: 5, stoppedAt: null, lastGoodRunAt: null },
    approvedAt: null,
    proofAt: null,
    undoneAt: null,
  }
  const repair = { mine: true, steps: [step], choices: ['approve', 'reject'] }

  assert.deepEqual(parseWorkflowRun({ ...run, repair })?.repair, repair)
  assert.equal('repair' in (parseWorkflowRun({ ...run, repair: null }) ?? {}), false)
  assert.deepEqual(
    parseRepair({
      steps: [step, { ...step, phase: 'from-the-future' }, { ...step, preview: { name: 'x' } }],
      choices: ['approve', 'format-the-disk'],
    }),
    { mine: false, steps: [step, { ...step, preview: null }], choices: ['approve'] },
  )
  assert.deepEqual(parseWorkflow({ ...workflow, stages: [repairStage] })?.stages, [repairStage])
  const { key, title, timeoutMinutes } = repairStage
  const unknown = { key, title, timeoutMinutes, kind: 'unknown' }

  for (const stage of [
    { ...repairStage, action: 'from-the-future' },
    { ...repairStage, kind: 'from-the-future' },
  ])
    assert.deepEqual(parseWorkflow({ ...workflow, stages: [stage] })?.stages, [unknown])
})

test('a choice after a failed step crosses only with the version seen and a bounded guidance', () => {
  const op = { kind: 'recoverWorkflowRun', projectId, runId, version: 7 } as const

  assert.deepEqual(workflowsRequest(team, { ...op, choice: 'retry', guidance: 'Shorter' }), {
    method: 'POST',
    path: `${base}/runs/${runId}/recover`,
    body: { choice: 'retry', version: 7, guidance: 'Shorter' },
  })
  assert.deepEqual(workflowsRequest(team, { ...op, choice: 'confirm' }).body, {
    choice: 'confirm',
    version: 7,
  })
  const handoff = { choice: 'handoff', sessionId: 's2', guidance: 'Shorter' } as const

  assert.deepEqual(workflowsRequest(team, { ...op, ...handoff }).body, { ...handoff, version: 7 })

  const preview = {
    ...op,
    kind: 'previewWorkflowHandoff',
    sessionId: 's2',
    guidance: 'Shorter',
  } as const

  assert.equal(isWorkflowsOperation(preview), true)
  assert.deepEqual(workflowsRequest(team, preview), {
    method: 'POST',
    path: `/teams/${team}/mexerica-projects/${projectId}/workflows/runs/${runId}/handoff-preview`,
    body: { sessionId: 's2', guidance: 'Shorter', version: 7 },
  })
  assert.throws(() => workflowsRequest(team, { ...preview, sessionId: '' }))
  for (const bad of [
    { choice: 'cancel' },
    { choice: 'skip', version: undefined },
    { choice: 'skip', guidance: 'x' },
    { choice: 'retry', guidance: 'x'.repeat(501) },
    { choice: 'handoff' },
    { choice: 'handoff', sessionId: ' ' },
    { choice: 'handoff', sessionId: 'x'.repeat(129) },
    { choice: 'retry', sessionId: 's2' },
  ])
    assert.throws(() => workflowsRequest(team, { ...op, ...bad } as never))
})

test('a step handed over reads back, and a row it does not know is left out', () => {
  const read = parseWorkflowRun({
    ...run,
    stepBots: [
      { stageKey: 'a', sessionId: 's2' },
      { stageKey: 'b', sessionId: null },
      { stageKey: 'c', sessionId: '' },
      { sessionId: 's3' },
    ],
  })

  assert.deepEqual(read?.stepBots, [
    { stageKey: 'a', sessionId: 's2' },
    { stageKey: 'b', sessionId: null },
    { stageKey: 'c', sessionId: null },
  ])
  assert.deepEqual(parseWorkflowRun({ ...run, stepBots: [] }), run)
})

test('a failed step reads back; an older server and a newer cause never break the page', () => {
  const failure = {
    stageKey: 'work',
    cause: 'reported',
    said: 'No access',
    version: 7,
    choices: ['retry', 'skip', 'confirm', 'cancel'],
    canGuide: true,
  }
  const setAside = [{ stageKey: 'plan', choice: 'skip' }]
  const read = parseWorkflowRun({ ...run, status: 'paused', failure, setAside })

  assert.deepEqual(read?.failure, failure)
  assert.deepEqual(read?.setAside, setAside)
  assert.deepEqual(parseWorkflowRun({ ...run, failure: null, setAside: [] }), run)
  assert.deepEqual(
    parseWorkflowRun({
      ...run,
      failure: {
        ...failure,
        cause: 'from-the-future',
        said: ' ',
        choices: ['skip', 'explode'],
        canGuide: 'yes',
      },
      setAside: [...setAside, { stageKey: 'x', choice: 'explode' }],
    })?.failure,
    { ...failure, cause: 'unknown', said: null, choices: ['skip'], canGuide: false },
  )
  assert.equal(
    parseWorkflowRun({ ...run, failure: { ...failure, version: 'x' } })?.failure,
    undefined,
  )
})

test('stopped automations keep only well-formed entries', () => {
  const row = { id: automationId, name: 'Relatório', failures: 5, stoppedAt: run.createdAt }

  assert.deepEqual(
    parseStoppedAutomations({
      automations: [{ ...row, prompt: 'x' }, { ...row, id: 'bad' }, null],
    }),
    [row],
  )
  assert.deepEqual(parseStoppedAutomations(null), [])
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
  const repair = { id: 'stopped-automation', title: 'Stopped automation', stages: [repairStage] }

  assert.deepEqual(
    parseWorkflowTemplates({
      templates: [repair, { ...repair, stages: [{ ...repairStage, action: 'from-the-future' }] }],
    }),
    [repair],
  )
})

test('only a queued run with a confirmed cause retains a waiting reason', () => {
  assert.equal(
    parseWorkflowRun({ ...run, status: 'queued', queueWait: 'workflow_capacity' })?.queueWait,
    'workflow_capacity',
  )
  assert.equal(
    parseWorkflowRun({ ...run, status: 'queued', queueWait: 'team_capacity' })?.queueWait,
    'team_capacity',
  )
  assert.equal(
    parseWorkflowRun({ ...run, status: 'queued', queueWait: 'other-reason' })?.queueWait,
    undefined,
  )
  assert.equal(parseWorkflowRun({ ...run, queueWait: 'team_capacity' })?.queueWait, undefined)
})

test('the approval proof can only name the nearest Agent step from the original run', () => {
  const stages = [agentStage, { ...agentStage, key: 'verify' }, approvalStage]
  const snapshot = { ...run, workflowRevision: 1, stages, stageIndex: 2 }
  const proof = { stageKey: 'verify', attempt: 2, round: 4, status: 'withheld' }

  assert.deepEqual(parseWorkflowRun({ ...snapshot, proof })?.proof, proof)
  assert.equal(
    parseWorkflowRun({ ...snapshot, proof: { ...proof, stageKey: 'build' } })?.proof,
    null,
  )
  assert.equal(parseWorkflowRun({ ...snapshot, proof: { ...proof, round: -1 } })?.proof, null)
  assert.equal(parseWorkflowRun(snapshot)?.proof, undefined)
})

test('step receipts are projected onto the original Bot steps, without hidden text', () => {
  const stages = [
    agentStage,
    { ...agentStage, key: 'empty' },
    { ...agentStage, key: 'withheld' },
    approvalStage,
  ]
  const recorded = { stageKey: 'build', at: run.updatedAt, status: 'recorded', output: '42' }
  const read = parseWorkflowRun({
    ...run,
    stageIndex: 3,
    workflowRevision: 5,
    stages,
    receipts: [
      recorded,
      { ...recorded, stageKey: 'approve' },
      { ...recorded, stageKey: 'unknown' },
      { ...recorded, stageKey: 'empty', status: 'empty' },
      { ...recorded, stageKey: 'withheld', status: 'withheld' },
    ],
  })

  assert.equal(read?.workflowRevision, 5)
  assert.deepEqual(read?.stages, stages)
  assert.deepEqual(read?.receipts, [
    recorded,
    { ...recorded, stageKey: 'empty', status: 'empty', output: null },
    { ...recorded, stageKey: 'withheld', status: 'withheld', output: null },
  ])
})

test('a malformed or ambiguous receipt never lends its text to a step', () => {
  const recorded = { stageKey: 'build', at: run.updatedAt, status: 'recorded', output: '42' }
  const original = { ...run, workflowRevision: 5, stages: workflow.stages }

  for (const receipts of [
    [recorded, { ...recorded, status: 'withheld' }],
    [{ ...recorded, output: ' ' }],
    [{ ...recorded, at: 'invalid' }],
    [{ ...recorded, status: 'unknown' }],
    [null, [], 'invalid'],
    null,
  ]) {
    assert.deepEqual(parseWorkflowRun({ ...original, receipts })?.receipts, [])
  }
  assert.equal(parseWorkflowRun(run)?.stages, undefined)
  assert.equal(parseWorkflowRun(run)?.receipts, undefined)
  assert.equal(
    parseWorkflowRun({
      ...original,
      repair: { mine: false, steps: [], choices: [] },
      receipts: [recorded],
    })?.receipts,
    undefined,
  )
  assert.deepEqual(parseWorkflowRun({ ...run, workflowRevision: 1 })?.stages, [])
  assert.deepEqual(parseWorkflowRun({ ...original, stages: [agentStage, agentStage] })?.stages, [])
  assert.deepEqual(parseWorkflowRun({ ...original, stages: [null, approvalStage] })?.stages, [])
})

test('confirmation setup and request use the workflow routes and reject malformed values', () => {
  const stage = {
    key: 'confirmation',
    title: 'Wait for confirmation',
    kind: 'confirmation_wait',
    timeoutMinutes: 60,
    triggerId: automationId,
    event: 'request.confirmed',
  }

  assert.deepEqual(create({ ...draft, stages: [stage] }), {
    method: 'POST',
    path: base,
    body: { ...draft, name: 'Ship it', sessionId: 'session-a', stages: [stage] },
  })
  assert.throws(() => create({ ...draft, stages: [{ ...stage, triggerId: 'other' }] }))
  assert.throws(() => create({ ...draft, stages: [{ ...stage, event: 'some event' }] }))
  assert.throws(() => create({ ...draft, stages: [{ ...stage, timeoutMinutes: 1_441 }] }))
  const start = (confirmationRequest: string) =>
    workflowsRequest(team, { kind: 'startWorkflowRun', projectId, workflowId, confirmationRequest })

  assert.deepEqual(start('482'), {
    method: 'POST',
    path: `${base}/${workflowId}/runs`,
    body: { confirmationRequest: '482' },
  })
  assert.throws(() => start('482/483'))
})

test('confirmation snapshots keep stage order and never carry fields from the raw notice', () => {
  const stage = {
    key: 'confirmation',
    title: 'Wait for confirmation',
    kind: 'confirmation_wait',
    timeoutMinutes: 60,
  }
  const receipt = {
    stageKey: stage.key,
    attempt: 0,
    round: 1,
    status: 'closed_attempt',
    receivedAt: run.createdAt,
    usedAt: null,
  }
  const parsed = parseWorkflowRun({
    ...run,
    workflowRevision: 1,
    stages: [stage, approvalStage],
    confirmationRequest: '482',
    confirmationWait: {
      stageKey: stage.key,
      status: 'needs_review',
      attempt: 0,
      round: 2,
      canSkip: true,
    },
    confirmationHistory: [
      { ...receipt, payload: 'private notice', request: '483' },
      { ...receipt, receivedAt: 'invalid' },
    ],
  })

  assert.deepEqual(parsed?.stages, [stage, approvalStage])
  assert.equal(parsed?.confirmationRequest, '482')
  assert.equal(parsed?.confirmationWait?.canSkip, undefined)
  assert.deepEqual(parsed?.confirmationHistory, [receipt])
})

test('the sales correction bridge binds the action to the reviewed workflow and run', () => {
  for (const action of ['rehearse', 'apply'] as const) {
    const request = workflowsRequest(team, {
      kind: 'workflowCorrection',
      projectId,
      workflowId,
      action,
      revision: 2,
      runId,
    })

    assert.deepEqual(request, {
      method: 'POST',
      path: `${base}/${workflowId}/correction`,
      body: { action, revision: 2, runId },
    })
  }
  assert.deepEqual(
    workflowsRequest(team, {
      kind: 'workflowCorrection',
      projectId,
      workflowId,
      action: 'restore',
      revision: 3,
    }),
    {
      method: 'POST',
      path: `${base}/${workflowId}/correction`,
      body: { action: 'restore', revision: 3 },
    },
  )
  assert.throws(() =>
    workflowsRequest(team, {
      kind: 'workflowCorrection',
      projectId,
      workflowId,
      action: 'apply',
      revision: 2,
      runId: 'other',
    }),
  )
  assert.throws(() =>
    workflowsRequest(team, {
      kind: 'workflowCorrection',
      projectId,
      workflowId,
      action: 'restore',
      revision: 0,
    }),
  )
})
