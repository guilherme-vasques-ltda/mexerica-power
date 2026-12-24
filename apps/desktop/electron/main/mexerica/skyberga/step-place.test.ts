// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { NO_DRAFTS } from './recipient.ts'
import { createStepPlace } from './step-place.ts'
import { readWorkSteps } from './work-step.ts'

import type { Sight } from './window-view.ts'

const page = (content: string, identity = 'first', around = content): Sight => ({
  window: { appPid: 10, windowId: 2, identity, site: 'https://lab.test' },
  page: true,
  pageContent: content,
  content,
  around,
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

test('a refused field is still in its place when only what is in the fields differs', async () => {
  const form = [
    { action: 'open_url', url: 'https://lab.test/form' },
    { action: 'type', role: 'AXTextField', label: 'Name', text: 'Ana' },
    { action: 'type', role: 'AXTextField', label: 'City', text: 'Recife' },
    { action: 'click', role: 'AXButton', label: 'Send', ends: 'send', what: 'form' },
  ]
  const after = async (reading: Sight | null) => {
    const place = opening(form, [page('form'), page('form'), ...(reading ? [reading] : [])])

    await place.settle(0)
    assert.equal(await place.check(1, false), 'here')

    return { gone: await place.gone(1), content: place.of(1)?.content }
  }

  // The cursor went into the field and the browser drew its own button there.
  assert.deepEqual(await after(page('with button', 'first', 'form')), {
    gone: false,
    content: 'with button',
  })
  assert.deepEqual(await after(null), { gone: false, content: 'form' })
  assert.equal((await after(page('other page'))).gone, true)
  assert.equal((await after(page('with button', 'other', 'form'))).gone, true)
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

test('a lookalike or unproven origin cannot take the fields of the page asked for', async () => {
  const form = [
    { action: 'open_url', url: 'https://lab.test/form' },
    { action: 'type', role: 'AXTextField', label: 'Name', text: 'Ana' },
    { action: 'type', role: 'AXTextField', label: 'City', text: 'Recife' },
    { action: 'click', role: 'AXButton', label: 'Send', ends: 'send', what: 'form' },
  ]

  for (const site of ['https://other.test', 'http://lab.test', 'https://lab.test:8443', null]) {
    const sight = page('identical')

    sight.window.site = site
    const place = opening(form, [sight, sight])

    await place.settle(0)
    assert.notEqual(await place.check(1, false), 'here')
  }
})
