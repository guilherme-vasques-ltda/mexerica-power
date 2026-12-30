import assert from 'node:assert/strict'
import { test } from 'node:test'

import { announcesPageWatch, editablePageWatch, pageWatchInput } from './pageWatch.ts'

import type { AgentTrigger } from '../../api/agent-trigger-types.ts'

const scheduled = { triggerType: 'cron' } as AgentTrigger

test('waits for the server capability and preserves other saved checks', () => {
  assert.equal(announcesPageWatch({ pageWatch: 1 }), true)
  assert.equal(announcesPageWatch({ scheduledChecks: 1 }), false)
  assert.equal(editablePageWatch(scheduled), true)
  assert.equal(editablePageWatch({ ...scheduled, scheduledGate: { kind: 'reads' } }), false)
  assert.equal(editablePageWatch({ ...scheduled, precheck: { kind: 'http' } }), false)
  assert.equal(editablePageWatch({ ...scheduled, triggerType: 'webhook' }), false)
})

test('prepares a plain HTTPS page without credentials or a custom port', () => {
  assert.deepEqual(pageWatchInput('  https://example.com'), {
    kind: 'http',
    watchPage: true,
    url: 'https://example.com/',
  })
  for (const address of [
    '',
    'http://example.com',
    'https://user:pwd@example.com',
    'https://example.com:8181',
  ])
    assert.equal(pageWatchInput(address), null)
})
