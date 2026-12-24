// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { NO_DRAFTS } from './recipient.ts'
import { createStepPlace } from './step-place.ts'
import { readWorkSteps } from './work-step.ts'

import type { Sight } from './window-view.ts'

const page = (content: string, identity = 'first'): Sight => ({
  window: { appPid: 10, windowId: 2, identity },
  page: true,
  pageContent: content,
  content,
  around: content,
  names: [],
  sentItems: [],
  screen: { app: 'Safari', title: 'Test', controls: [], more: false },
})

function opening(items: object[], readings: Sight[]) {
  const steps = readWorkSteps(items)!
  const place = createStepPlace({
    steps,
    shown: null,
    drafts: NO_DRAFTS,
    pending: new Set(),
    here: () => page('loading').window,
    look: async () => readings.shift() ?? null,
    appears: async () => true,
    wait: async () => readings.length > 0,
  })

  return place
}

test('the first field waits for two matching page readings in the same window', async () => {
  const form = [
    { action: 'open_url', url: 'https://lab.test/form' },
    { action: 'type', role: 'AXTextField', label: 'Name', text: 'Ana' },
    { action: 'type', role: 'AXTextField', label: 'City', text: 'Recife' },
    { action: 'click', role: 'AXButton', label: 'Send', ends: 'send', what: 'form' },
  ]
  const reads = ['header', 'fields', 'complete', 'complete'].map((part) => page(part))
  const place = opening(form, reads)

  await place.settle(0)
  assert.equal(await place.check(1, false), 'here')
  assert.equal(place.of(1)?.content, 'complete')
  assert.equal(reads.length, 0)
  const changed = opening(form, [page('loading'), page('done', 'other'), page('done', 'other')])

  await changed.settle(0)
  assert.equal(await changed.check(1, false), 'changed')
})

test('delete after opening cannot follow a different title during the first reading', async () => {
  const place = opening(
    [
      { action: 'open_app', app: 'Messenger' },
      { action: 'click', role: 'AXButton', label: 'Delete', ends: 'delete' },
    ],
    [page('other', 'other')],
  )

  await place.settle(0)
  assert.equal(await place.check(1, false), 'changed')
})
