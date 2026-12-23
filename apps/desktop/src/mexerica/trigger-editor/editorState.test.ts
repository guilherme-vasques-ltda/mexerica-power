import assert from 'node:assert/strict'
import { test } from 'node:test'

import { initialTriggerDraft, previewRuns, triggerEditPatch } from './editorState.ts'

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
