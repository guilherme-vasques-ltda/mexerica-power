import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  initialTriggerDraft,
  previewRuns,
  previewSchedule,
  stopPointLines,
  triggerDraftExpiry,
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

test('a future expiry at or before the first calculable run warns even on an expiry-only edit', () => {
  const after = new Date('2026-12-28T13:00:00Z')
  const daily = '0 9 * * *'
  const zone = 'America/Sao_Paulo'
  const first = new Date('2026-12-29T12:00:00Z')

  for (const localHour of [8, 9, 10]) {
    const expiry = new Date(Date.UTC(2026, 11, 29, localHour + 3))
    const preview = previewSchedule(daily, zone, after, expiry)

    assert.deepEqual(preview, {
      runs: localHour === 10 ? [first] : [],
      conflict: localHour < 10 ? { first, expiry } : undefined,
    })
  }

  assert.equal(previewSchedule(daily, zone, after).conflict, undefined)
  assert.equal(previewSchedule(daily, zone, after, after).conflict, undefined)
  assert.equal(previewSchedule('0 9 31 2 *', zone, after, first).conflict, undefined)
  assert.equal(previewSchedule(daily, 'Invalid/Zone', after, first).conflict, undefined)
  assert.equal(previewSchedule(daily, zone, after, new Date('invalid')).conflict, undefined)
})

test('a rename still saves an existing schedule with no runs before expiry', () => {
  const before = { ...trigger, expiresAt: '2026-12-21T11:00:00Z' }
  const draft = initialTriggerDraft(before)

  assert.deepEqual(triggerEditPatch(before, { ...draft, name: 'New name' }, now), {
    patch: { name: 'New name' },
  })
})

test('a schedule edit previews an unchanged expiry with its stored seconds', () => {
  const savedExpiry = '2026-12-21T12:34:56.000Z'
  const before = { ...trigger, timeZone: 'UTC', expiresAt: savedExpiry }
  const baseline = initialTriggerDraft(before)
  const draft = { ...baseline, expression: '34 12 * * *' }
  const preview = previewSchedule(
    draft.expression,
    draft.zone,
    now,
    triggerDraftExpiry(draft.expiry, baseline.expiry, savedExpiry),
  )

  assert.deepEqual(preview, { runs: [new Date('2026-12-21T12:34:00Z')], conflict: undefined })
  assert.deepEqual(triggerEditPatch(before, draft, now), {
    patch: { cronExpression: draft.expression, timeZone: 'UTC' },
  })
  const editedExpiry = initialTriggerDraft({ ...before, expiresAt: '2026-12-21T12:33:00Z' }).expiry

  assert.equal(
    triggerDraftExpiry(editedExpiry, baseline.expiry, savedExpiry)?.toISOString(),
    '2026-12-21T12:33:00.000Z',
  )
  assert.equal(triggerDraftExpiry('', baseline.expiry, savedExpiry), undefined)
})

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
