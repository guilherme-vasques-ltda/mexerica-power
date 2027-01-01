// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { NO_DRAFTS } from './recipient.ts'
import { createStepPlace } from './step-place.ts'
import { sightOf } from './window-view.ts'
import { readWorkSteps } from './work-step.ts'

const field = { role: 'AXTextField', title: 'Delivery address' }
const button = { role: 'AXButton', title: 'Save' }
const label = { role: 'AXStaticText', label: field.title }
const heading = { role: 'AXHeading', label: 'Delivery' }
const contents = [heading, label, field, button]

function page(items = contents, site = 'https://shop.test') {
  const nodes = [{ role: 'AXWebArea' }, ...items].map((node, index) => ({
    ...node,
    index,
    parent_index: index ? 0 : null,
    depth: index ? 1 : 0,
  }))

  return sightOf({
    nodes,
    site,
    appName: 'Safari',
    windowTitle: 'Delivery',
    pid: 123,
    window_id: 2,
    surfaceIdentity: 'window',
    snapshot_id: 'snapshot',
    frontmost: true,
    observedAt: 1,
    displayId: 'display',
    scale: 1,
    windowFrame: { x: 0, y: 0, width: 800, height: 600 },
  })
}

function form(first = page(), last = first, action = button.title, name = field.title) {
  const steps = readWorkSteps([
    { action: 'type', role: field.role, label: name, text: 'example' },
    { action: 'click', role: button.role, label: action, ends: 'send', what: 'form' },
  ])!
  const readings = [first, last]

  return createStepPlace({
    steps,
    turnId: 'test',
    shown: null,
    drafts: NO_DRAFTS,
    pending: new Map(),
    here: () => first.window,
    look: async () => readings.shift() ?? null,
    appears: async () => true,
    wait: async () => false,
  })
}

test('a single labelled field with its own save button is a form before typing and saving', async () => {
  const place = form()

  assert.equal(await place.check(0, false), 'here')
  assert.equal(await place.check(1, false), 'here')
})

test('a lone message, a partial label, a different button or a changed page is not that form', async () => {
  const chat = page([...contents, { role: 'AXTextArea', title: 'Message' }])

  for (const bad of [
    form(chat),
    form(page([...contents, { role: 'AXLog', title: 'History' }])),
    form(page([...contents, { role: 'AXWebArea', title: 'Other' }])),
    form(page([heading, field, button])),
    form(page(contents, '')),
    form(page(), page(), 'Send'),
    form(page(), page(), 'Save', 'Delivery'),
    form(page([heading, label, field, { ...button, title: 'Send' }]), page(), 'Send'),
  ])
    assert.notEqual(await bad.check(0, false), 'here')
  const place = form(page(), chat)

  assert.equal(await place.check(0, false), 'here')
  assert.notEqual(await place.check(1, false), 'here')
})
