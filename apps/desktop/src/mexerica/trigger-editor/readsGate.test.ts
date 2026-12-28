import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  announcesGateReads,
  emptyStep,
  hasOtherGate,
  parseGateStatus,
  parseGateTest,
  readsGateChanged,
  readsGateDraft,
  readsGateInput,
  readsGatePatch,
} from './readsGate.ts'

import type { AgentTrigger } from '../../api/agent-trigger-types.ts'
import type { ReadsGateDraft } from './readsGate.ts'

const base: AgentTrigger = {
  id: 'fictional-trigger',
  userId: 'fictional-owner',
  name: 'Check notes',
  messageTemplate: 'Read what changed.',
  enabled: true,
  triggerType: 'cron',
  cronExpression: '0 9 * * *',
  timeZone: 'America/Sao_Paulo',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}
const saved: AgentTrigger = {
  ...base,
  scheduledGate: {
    kind: 'reads',
    steps: [{ op: 'notes_changed', category: 'Clients', greaterThan: 2 }],
    ownerConsent: { approvedBy: 'fictional-owner', approvedAt: '2026-12-01T00:00:00.000Z' },
  },
}
const task = '123e4567-e89b-42d3-a456-426614174000'

test('a saved check opens as a draft, with its permission standing', () => {
  assert.deepEqual(readsGateDraft(saved), {
    steps: [{ op: 'notes_changed', target: '', category: 'Clients', greaterThan: '2', to: '' }],
    combine: 'any',
    consent: true,
  })
  assert.equal(readsGateDraft(base), null)
  assert.equal(
    readsGateDraft({
      ...saved,
      scheduledGate: { ...saved.scheduledGate!, ownerConsent: { revokedAt: 'x' } },
    })?.consent,
    false,
  )
})

test('a check of another kind is left alone and never shown as reads', () => {
  const other = { ...base, scheduledGate: { kind: 'http', url: 'https://example.com' } }

  assert.equal(hasOtherGate(other), true)
  assert.equal(hasOtherGate(saved), false)
  assert.equal(hasOtherGate(base), false)
  assert.equal(readsGateDraft(other), null)
})

test('only valid steps and a given permission can be saved', () => {
  const draft: ReadsGateDraft = { steps: [emptyStep()], combine: 'any', consent: false }

  assert.deepEqual(readsGateInput(draft, { needsConsent: false }), {
    gate: { kind: 'reads', steps: [{ op: 'notes_changed' }] },
  })
  assert.deepEqual(readsGateInput(draft, { needsConsent: true }), { problem: 'consent' })
  assert.deepEqual(readsGateInput({ ...draft, steps: [] }, { needsConsent: false }), {
    problem: 'steps',
  })
  assert.deepEqual(
    readsGateInput({ ...draft, steps: new Array(5).fill(emptyStep()) }, { needsConsent: false }),
    { problem: 'steps' },
  )
  for (const step of [
    { ...emptyStep('task_status'), target: 'not-a-uuid' },
    { ...emptyStep('conversation_new_messages'), target: '' },
    { ...emptyStep(), greaterThan: '201' },
    { ...emptyStep(), greaterThan: '1.5' },
    { ...emptyStep(), category: 'x'.repeat(41) },
  ])
    assert.deepEqual(readsGateInput({ ...draft, steps: [step] }, { needsConsent: false }), {
      problem: 'steps',
    })
  assert.deepEqual(
    readsGateInput(
      {
        steps: [
          { ...emptyStep('task_status'), target: task, to: 'completed' },
          { ...emptyStep('conversation_new_messages'), target: 'chat-1', greaterThan: '3' },
        ],
        combine: 'all',
        consent: true,
      },
      { needsConsent: true },
    ),
    {
      gate: {
        kind: 'reads',
        combine: 'all',
        steps: [
          { op: 'task_status', taskId: task, to: 'completed' },
          { op: 'conversation_new_messages', sessionId: 'chat-1', greaterThan: 3 },
        ],
      },
    },
  )
})

test('the save carries the check only when it changed, always with the permission', () => {
  const before = readsGateDraft(saved)

  assert.deepEqual(readsGatePatch(before, before), {})
  assert.deepEqual(readsGatePatch(null, null), {})
  assert.deepEqual(readsGatePatch(before, null), { patch: { scheduledGate: null } })

  const next = { ...before!, steps: [{ ...before!.steps[0], category: 'Leads' }] }

  assert.deepEqual(readsGatePatch(before, next), {
    patch: {
      scheduledGate: {
        kind: 'reads',
        ownerConsent: true,
        steps: [{ op: 'notes_changed', category: 'Leads', greaterThan: 2 }],
      },
    },
  })
  assert.deepEqual(readsGatePatch(before, { ...next, consent: false }), {
    patch: { scheduledGate: { kind: 'reads', ownerConsent: false } },
  })
  const revoked = { ...before!, consent: false }

  assert.deepEqual(readsGatePatch(revoked, revoked), {})
  assert.deepEqual(readsGatePatch(revoked, { ...revoked, combine: 'all' }), { problem: 'consent' })
  assert.equal(readsGateChanged(before, { ...before!, combine: 'all' }), true)
  assert.deepEqual(readsGatePatch(null, { steps: [emptyStep()], combine: 'any', consent: false }), {
    problem: 'consent',
  })
})

test('the status and the test answer are read defensively', () => {
  assert.deepEqual(
    parseGateStatus({
      hasGate: true,
      lastResult: { at: '2026-12-01T00:00:00.000Z', decision: 'skip', reason: 'no_change' },
      pausedAt: null,
    }),
    {
      hasGate: true,
      lastResult: {
        at: '2026-12-01T00:00:00.000Z',
        decision: 'skip',
        reason: 'no_change',
        errored: false,
      },
      pausedAt: null,
    },
  )
  assert.equal(parseGateStatus({ lastResult: null }), null)
  assert.equal(parseGateStatus(null), null)
  assert.equal(parseGateStatus({ hasGate: true, lastResult: { decision: 'x' } })?.lastResult, null)
  assert.deepEqual(parseGateTest({ wouldWake: false, reason: 'no_change', tokens: 0 }), {
    wouldWake: false,
    reason: 'no_change',
  })
  assert.equal(parseGateTest({ reason: 'x' }), null)
})

test('an app reads the announcement: an older server, which says nothing, hides the check', () => {
  assert.equal(announcesGateReads({ botSections: 1, automationCalendar: 1 }), false)
  assert.equal(announcesGateReads({ botSections: 1, automationCalendar: 1, loops: 1 }), false)
  assert.equal(announcesGateReads({ botSections: 1, automationCalendar: 1, gateReads: 1 }), true)
  assert.equal(announcesGateReads({ gateReads: 2 }), false)
  assert.equal(announcesGateReads(null), false)
})

test('a People date has a required label and an optional exact contact, with fresh consent', () => {
  const step = { ...emptyStep('people_date'), category: 'Birthday', target: task }
  const draft: ReadsGateDraft = { steps: [step], combine: 'any', consent: true }

  assert.deepEqual(readsGateInput(draft, { needsConsent: true }).gate?.steps, [
    { op: 'people_date', label: 'Birthday', personId: task },
  ])
  assert.equal(
    readsGatePatch(draft, { ...draft, steps: [{ ...step, target: '' }], consent: false }).problem,
    'consent',
  )
  assert.deepEqual(readsGatePatch(draft, { ...draft, consent: false }).patch?.scheduledGate, {
    kind: 'reads',
    ownerConsent: false,
  })
  assert.equal(
    readsGateInput({ ...draft, steps: [{ ...step, category: ' ' }] }, { needsConsent: true })
      .problem,
    'steps',
  )
})
