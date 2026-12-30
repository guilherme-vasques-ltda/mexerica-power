import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { applyStageOutcome } from './machine'
import { presentRun } from './present'
import { recordReceipt, recordStep } from './receipts'
import { recoverRun } from './recover'
import { workflowRunView } from './tools'

import type { StageDef, StageOutcome } from './policy'
import type { WorkflowRun } from './store'

const at = new Date('2026-12-22T16:00:00Z')
const origin = { stageKey: 'work', attempt: 0, round: 0 }
const viewer = { userId: 'reader', canDecide: false }
const agent: StageDef = {
  kind: 'agent_step',
  key: 'work',
  title: 'Import',
  instructions: 'Original instructions',
  timeoutMinutes: 10,
}
const review: StageDef = {
  kind: 'human_approval',
  key: 'review',
  title: 'Review',
  prompt: 'Approve the original import?',
  timeoutMinutes: 60,
}

function running(stages: StageDef[] = [agent, review]): WorkflowRun {
  return {
    _id: new ObjectId(),
    teamId: 'team',
    projectId: 'project',
    workflowId: new ObjectId(),
    workflowRevision: 4,
    definitionSnapshot: {
      stages,
      maxAttemptsPerStage: 3,
      sessionId: 'private',
      createdBy: 'owner',
    },
    stageIndex: 0,
    attempt: 0,
    status: 'running',
    stageStartedAt: at,
    idempotencyKey: 'work',
    completedEffects: [],
    startedBy: 'owner',
    tokens: 0,
    history: [],
    version: 1,
    queuedAt: at,
    createdAt: at,
    updatedAt: at,
  }
}

function accept(run: WorkflowRun, text?: string | null, outcome: StageOutcome = 'advance') {
  const result = applyStageOutcome(run, run.definitionSnapshot, outcome, at)

  if (!result.ok) throw new Error(result.error)

  return recordStep(run, result.state, outcome, text, at)
}

describe('workflow receipts', () => {
  test('only a Bot advancing, including the final step, produces a receipt', () => {
    const run = running([agent])

    for (const outcome of ['wait', 'block', 'fail', 'retry'] as const) {
      expect(accept(run, 'Not ready', outcome)).toBeUndefined()
    }
    expect(accept(run, '42 entries')).toEqual([
      { ...origin, at, status: 'recorded', output: '42 entries' },
    ])
    run.definitionSnapshot.maxTokensPerRun = 1
    run.tokens = 2
    expect(accept(run, 'Over limit')).toBeUndefined()
    expect(accept(running([{ ...agent, kind: 'notify', message: 'Notice' }]))).toBeUndefined()
  })

  test('a held summary, an omitted one and a run from an older server are different', () => {
    const run = running()

    expect(accept(run, null)).toEqual([{ ...origin, at, status: 'withheld', output: null }])
    for (const empty of ['', undefined, '   '])
      expect(accept(run, empty)).toEqual([{ ...origin, at, status: 'empty', output: null }])
    expect(presentRun({ ...run, lastOutput: 'Legacy' }, at, viewer)).toMatchObject({
      proof: { stageKey: 'work', status: 'unverified' },
      receipts: [],
      lastOutput: null,
    })
  })

  test('the bounded excerpt never cuts a surrogate pair in two', () => {
    const start = 'X'.repeat(510)

    expect(accept(running(), `${start}🍊more`)?.[0]?.output).toBe(`${start}…`)
  })

  test('keeps the approval and stage labels from this run without exposing configuration', () => {
    const run = running([
      agent,
      review,
      { key: 'note', kind: 'notify', title: 'Notify', timeoutMinutes: 2, message: 'Internal note' },
      {
        key: 'check',
        kind: 'gate_check',
        title: 'Check',
        timeoutMinutes: 2,
        gate: { kind: 'http', url: 'https://example.invalid' },
      },
    ])

    run.receipts = accept(run, '38 confirmed')
    run.stageIndex = 1
    run.status = 'waiting_approval'
    const presented = presentRun(run, at, viewer)

    expect(presented.workflowRevision).toBe(4)
    expect(presented.stages.map((stage) => stage.title)).toEqual([
      'Import',
      'Review',
      'Notify',
      'Check',
    ])
    expect(presented.stages[1]).toMatchObject({ prompt: 'Approve the original import?' })
    expect(presented.receipts).toEqual([
      { ...origin, at: at.toISOString(), status: 'recorded', output: '38 confirmed' },
    ])
    for (const secret of ['private', 'Original instructions', 'Internal note', 'example.invalid'])
      expect(JSON.stringify(presented)).not.toContain(secret)
  })

  test('only a person allowed to hand over the failed step receives its original instructions', () => {
    const run = running()

    run.failure = { stageKey: 'work', cause: 'reported', at }
    run.status = 'paused'
    expect(presentRun(run, at, viewer).stages[0]).toMatchObject({ instructions: '' })
    const owner = presentRun(run, at, { userId: 'owner', canDecide: true })

    expect(owner.stages[0]).toMatchObject({ instructions: 'Original instructions' })
    expect(owner.stages[1]).toMatchObject({ prompt: '' })
  })

  test('the project cannot read private repair receipts or their approval text', () => {
    const run = running()

    run.repair = { ownerUserId: 'owner', automationId: 'private-automation', steps: [] }
    run.receipts = accept(run, 'Repair details')
    run.lastOutput = 'Repair details'
    run.stageIndex = 1
    run.status = 'waiting_approval'
    const other = presentRun(run, at, { ...viewer, canDecide: true })

    expect(other.receipts).toEqual([])
    expect(other.proof).toBeNull()
    expect(other.verdictOrigin).toBeNull()
    expect(workflowRunView(run, viewer.userId)).not.toHaveProperty('proof')
    expect(JSON.stringify(other)).not.toContain('Repair details')
    expect(JSON.stringify(other)).not.toContain('Approve the original import?')
    const owner = presentRun(run, at, { userId: 'owner', canDecide: true })

    expect(owner.receipts[0]?.output).toBe('Repair details')
  })

  test('a retained summary at approval keeps the earlier positive result in its own step', () => {
    const run = running([agent, { ...agent, key: 'verify', title: 'Verify' }, review])

    run.receipts = accept(run, 'Early success')
    run.lastVerdictOrigin = origin
    run.lastVerdict = {
      recordedAt: at.toISOString(),
      parse: 'ok',
      outcome: 'PASS',
      items: [{ item: 'EARLY', state: 'PASS' }],
      changes: [],
    }
    run.stageIndex = 1
    run.attempt = 1
    run.round = 2
    run.receipts = accept(run, null)
    run.stageIndex = 2
    run.attempt = 0
    run.status = 'waiting_approval'
    const presented = presentRun(run, at, viewer)

    expect(presented.proof).toEqual({
      stageKey: 'verify',
      status: 'withheld',
      attempt: 1,
      round: 2,
    })
    expect(presented.lastVerdict).toBeNull()
    expect(presented.receipts[0]).toMatchObject({ stageKey: 'work', output: 'Early success' })
    expect(workflowRunView(run, viewer.userId)).not.toHaveProperty('verdict')
  })

  test('an earlier attempt and round cannot provide the verdict for a new receipt', () => {
    const run = running()

    run.attempt = 2
    run.round = 3
    run.receipts = accept(run, 'New proof')
    run.stageIndex = 1
    run.status = 'waiting_approval'
    run.lastVerdict = {
      recordedAt: at.toISOString(),
      parse: 'ok',
      outcome: 'PASS',
      items: [{ item: 'CHECK', state: 'PASS' }],
      changes: [],
    }
    for (const previous of [{ ...origin, attempt: 2 }, { ...origin, round: 3 }, undefined]) {
      run.lastVerdictOrigin = previous
      expect(presentRun(run, at, viewer).lastVerdict).toBeNull()
    }
    run.lastVerdictOrigin = { ...origin, attempt: 2, round: 3 }
    expect(presentRun(run, at, viewer)).toMatchObject({
      lastOutput: 'New proof',
      lastVerdict: run.lastVerdict,
      verdictOrigin: run.lastVerdictOrigin,
    })
    expect(workflowRunView(run, viewer.userId)).toMatchObject({
      verdictOrigin: run.lastVerdictOrigin,
    })

    run.setAside = [{ stageKey: 'work', choice: 'skip', by: 'owner', at }]
    expect(presentRun(run, at, viewer)).toMatchObject({
      receipts: [],
      proof: { stageKey: 'work', status: 'skipped' },
      lastVerdict: null,
    })
    run.setAside = [{ stageKey: 'work', choice: 'confirm', by: 'owner', at }]
    run.receipts = recordReceipt({ ...run, stageIndex: 0 }, 'What the Agent said', at, 'confirmed')
    expect(presentRun(run, at, viewer)).toMatchObject({
      proof: { stageKey: 'work', status: 'recorded', completion: 'confirmed' },
      lastOutput: 'What the Agent said',
      lastVerdict: null,
    })
  })

  test('the latest verified result preserves a qualification beyond the receipt excerpt', () => {
    const full = `${'x'.repeat(620)}\nUse these numbers only after the final imports.`
    const run = running()

    run.attempt = 2
    run.round = 3
    run.receipts = accept(run, full)
    run.stageIndex = 1
    run.status = 'waiting_approval'
    run.lastOutput = full
    run.lastOutputStage = 'work'
    run.lastOutputOrigin = { ...origin, attempt: 2, round: 3 }
    const shown = presentRun(run, at, viewer)
    const excerpt = `${'x'.repeat(511)}…`

    expect(shown.lastOutput).toBe(full)
    expect(shown.receipts[0]?.output).toBe(excerpt)

    for (const previous of [
      undefined,
      { ...origin, attempt: 2, round: 2 },
      { ...origin, attempt: 1, round: 3 },
      { stageKey: 'earlier', attempt: 2, round: 3 },
    ]) {
      run.lastOutputOrigin = previous
      expect(presentRun(run, at, viewer).lastOutput).toBe(excerpt)
    }
  })
})

test('only the owner sees a recorded result after their explicit guided retry', () => {
  const run = running([agent])
  const failed = applyStageOutcome(run, run.definitionSnapshot, 'fail', at)

  if (!failed.ok) throw new Error('The step should fail before retry')
  const retry = recoverRun(
    { ...run, status: 'paused', failure: failed.state.failure, history: failed.state.history },
    run.definitionSnapshot,
    { choice: 'retry', by: 'owner', guidance: 'Private example that should not be returned' },
    at,
  )

  if (!retry.ok) throw new Error('The owner should be able to retry')
  const retried = { ...run, history: retry.state.history }
  const advanced = applyStageOutcome(retried, retried.definitionSnapshot, 'advance', at)

  if (!advanced.ok) throw new Error('The retried step should advance')
  const completed: WorkflowRun = {
    ...run,
    status: 'completed',
    history: advanced.state.history,
    receipts: recordStep(retried, advanced.state, 'advance', '42 entries', at),
  }
  const owner = { userId: 'owner', canDecide: true }

  expect(presentRun(completed, at, owner).receipts[0]).toHaveProperty('guidedRetry', true)
  expect(presentRun(completed, at, viewer).receipts[0]).not.toHaveProperty('guidedRetry')
  expect(JSON.stringify(presentRun(completed, at, owner))).not.toContain('Private example')

  for (const unsafe of [
    { ...completed, askedByOthers: true as const },
    { ...completed, status: 'cancelled' as const },
    { ...completed, startedBy: 'someone-else' },
    { ...completed, history: completed.history.slice(-1) },
    { ...completed, receipts: recordStep(retried, advanced.state, 'advance', null, at) },
  ])
    expect(presentRun(unsafe, at, owner).receipts[0]).not.toHaveProperty('guidedRetry')
})
