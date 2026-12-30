import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  initialTriggerDraft,
  previewRuns,
  stopPointLines,
  triggerEditPatch,
} from './editorState.ts'

import type { AgentTrigger } from '../../api/agent-trigger-types.ts'

const trigger: AgentTrigger = {
  id: 'fictional-trigger',
  userId: 'fictional-owner',
  name: 'Weekly digest',
  messageTemplate: 'Summarize the reading list.',
  enabled: true,
  triggerType: 'cron',
  cronExpression: '0 9 * * 1-5',
  timeZone: 'America/Sao_Paulo',
  expiresAt: '2099-01-10T12:34:56.000Z',
  timeoutSeconds: 120,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}
const now = new Date('2026-12-21T00:00:00Z')

test('a changed schedule carries its original time zone, and unchanged settings are omitted', () => {
  const draft = initialTriggerDraft(trigger)

  assert.deepEqual(
    triggerEditPatch(trigger, { ...draft, name: 'New digest', expression: '30 8 * * 1-5' }, now),
    {
      patch: { name: 'New digest', cronExpression: '30 8 * * 1-5', timeZone: 'America/Sao_Paulo' },
    },
  )
  assert.deepEqual(triggerEditPatch(trigger, draft, now), { patch: {} })
  assert.deepEqual(triggerEditPatch(trigger, { ...draft, expiry: '', timeout: 'default' }, now), {
    patch: { expiresAt: null, timeoutSeconds: null },
  })
})

test('old servers and channel posts can save existing fields without sending a timeout', () => {
  for (const before of [
    { ...trigger, timeoutSeconds: undefined },
    { ...trigger, timeoutEditable: false as const },
  ]) {
    const draft = initialTriggerDraft(before)

    assert.deepEqual(
      triggerEditPatch(before, { ...draft, instructions: 'Check new notes.', timeout: '300' }, now),
      {
        patch: { messageTemplate: 'Check new notes.' },
      },
    )
  }
})

test('required fields, ISO expiry and timeout bounds are validated before sending', () => {
  const draft = initialTriggerDraft(trigger)

  assert.equal(triggerEditPatch(trigger, { ...draft, name: ' ' }, now).problem, 'name')
  assert.equal(
    triggerEditPatch(trigger, { ...draft, instructions: '' }, now).problem,
    'instructions',
  )
  assert.equal(
    triggerEditPatch(trigger, { ...draft, expression: '0 25 * * *' }, now).problem,
    'schedule',
  )
  assert.equal(
    triggerEditPatch(trigger, { ...draft, expiry: '2020-01-01T09:00' }, now).problem,
    'expiry',
  )
  assert.equal(
    triggerEditPatch(trigger, { ...draft, timeout: 'custom', customSeconds: '29' }, now).problem,
    'timeout',
  )
  assert.deepEqual(
    triggerEditPatch(trigger, { ...draft, timeout: 'custom', customSeconds: '30' }, now),
    {
      patch: { timeoutSeconds: 30 },
    },
  )
})

test('the preview recalculates three future runs in the edited zone and stops at expiry', () => {
  const times = (zone: string) =>
    previewRuns(trigger.cronExpression!, zone, now).map((run) => run.toISOString())

  assert.deepEqual(times('America/Sao_Paulo'), [
    '2026-12-21T12:00:00.000Z',
    '2026-12-22T12:00:00.000Z',
    '2026-12-23T12:00:00.000Z',
  ])
  assert.equal(times('UTC')[0], '2026-12-21T09:00:00.000Z')
  assert.equal(
    previewRuns(trigger.cronExpression!, 'UTC', now, new Date('2026-12-22T00:00:00Z')).length,
    1,
  )
})

test('stop points are one per line, tidy, and sent only when they changed', () => {
  const before = { ...trigger, stopPoints: ['Send the email', 'Pay a bill'] }
  const draft = initialTriggerDraft(before)

  assert.equal(draft.stopPoints, 'Send the email\nPay a bill')
  assert.deepEqual(stopPointLines(' a  b \n\nA B\r\nc'), ['a b', 'c'])
  assert.deepEqual(
    triggerEditPatch(before, { ...draft, stopPoints: 'Send the email\n\n Pay a  bill \n' }, now),
    { patch: {} },
  )
  assert.deepEqual(triggerEditPatch(before, { ...draft, stopPoints: 'Pay a bill' }, now), {
    patch: { stopPoints: ['Pay a bill'] },
  })
  assert.deepEqual(triggerEditPatch(before, { ...draft, stopPoints: ' ' }, now), {
    patch: { stopPoints: [] },
  })
})

test('stop points stay within 10 lines of 200 characters', () => {
  const before = { ...trigger, stopPoints: [] }
  const draft = initialTriggerDraft(before)
  const problem = (stopPoints: string) =>
    triggerEditPatch(before, { ...draft, stopPoints }, now).problem
  const lines = (count: number) =>
    Array.from({ length: count }, (_, index) => `step ${String(index)}`).join('\n')

  assert.equal(problem(lines(10)), undefined)
  assert.equal(problem(lines(11)), 'stopPoints')
  assert.equal(problem('a'.repeat(200)), undefined)
  assert.equal(problem('a'.repeat(201)), 'stopPoints')
})

test('stop points are never sent to an old server or a channel post', () => {
  for (const before of [
    trigger,
    { ...trigger, stopPoints: [], timeoutEditable: false as const, timeoutSeconds: null },
  ])
    assert.deepEqual(
      triggerEditPatch(before, { ...initialTriggerDraft(before), stopPoints: 'Send' }, now),
      { patch: {} },
    )
})

test('one job per item is sent only when it changed, and never to an old server or a channel post', () => {
  const before = { ...trigger, itemJobs: false }
  const on = { ...initialTriggerDraft(before), itemJobs: true }

  assert.deepEqual(triggerEditPatch(before, initialTriggerDraft(before), now), { patch: {} })
  assert.deepEqual(triggerEditPatch(before, on, now), { patch: { itemJobs: true } })
  assert.deepEqual(
    triggerEditPatch({ ...before, itemJobs: true }, { ...on, itemJobs: false }, now),
    {
      patch: { itemJobs: false },
    },
  )
  assert.deepEqual(triggerEditPatch(trigger, on, now), { patch: {} })
  assert.deepEqual(triggerEditPatch({ ...before, timeoutEditable: false }, on, now), { patch: {} })
})

test('the news switch is sent only when changed, and never to an older server', () => {
  const always = { ...trigger, notifyMode: 'always' as const }
  const draft = initialTriggerDraft(always)

  assert.equal(draft.newsOnly, false)
  assert.deepEqual(triggerEditPatch(always, draft, now), { patch: {} })
  assert.deepEqual(triggerEditPatch(always, { ...draft, newsOnly: true }, now), {
    patch: { notifyMode: 'news' },
  })
  const news = { ...trigger, notifyMode: 'news' as const }

  assert.deepEqual(triggerEditPatch(news, { ...initialTriggerDraft(news), newsOnly: false }, now), {
    patch: { notifyMode: 'always' },
  })
  assert.deepEqual(triggerEditPatch(trigger, { ...draft, newsOnly: true }, now), { patch: {} })
})

test('quotes require the offered project capability and one job per item', () => {
  const legacy = { ...trigger, itemJobs: true }
  const eligible = { ...legacy, quoteEditable: true as const }
  const saved = { ...legacy, requireQuote: true }
  const require = { ...initialTriggerDraft(eligible), requireQuote: true }

  assert.deepEqual(triggerEditPatch(legacy, require, now), { patch: {} })
  assert.deepEqual(triggerEditPatch(eligible, require, now), { patch: { requireQuote: true } })
  assert.deepEqual(triggerEditPatch(eligible, { ...require, itemJobs: false }, now), {
    patch: { itemJobs: false },
  })
  assert.deepEqual(
    triggerEditPatch(saved, { ...initialTriggerDraft(saved), requireQuote: false }, now),
    { patch: { requireQuote: false } },
  )
})

test('only an owner on a supporting server can request or cancel a reserve', () => {
  const current = { ...trigger, reserve: null }
  const reserve = { percent: 10, hours: 3 }
  const choice = { ...initialTriggerDraft(current), reserve }

  assert.deepEqual(triggerEditPatch(trigger, choice, now), { patch: {} })
  assert.deepEqual(triggerEditPatch(current, choice, now), { patch: { reserve } })
  assert.deepEqual(triggerEditPatch({ ...current, reserve }, initialTriggerDraft(current), now), {
    patch: { reserve: null },
  })
})

test('turning on per-item quotes ignores an unsaved reserve choice', () => {
  const current = { ...trigger, reserve: null, itemJobs: false, quoteEditable: true as const }
  const draft = {
    ...initialTriggerDraft(current),
    itemJobs: true,
    requireQuote: true,
    reserve: { percent: 10, hours: 3 },
  }

  assert.deepEqual(triggerEditPatch(current, draft, now), {
    patch: { itemJobs: true, requireQuote: true },
  })
  assert.deepEqual(triggerEditPatch(current, { ...draft, itemJobs: false }, now), {
    patch: { reserve: draft.reserve },
  })
})
