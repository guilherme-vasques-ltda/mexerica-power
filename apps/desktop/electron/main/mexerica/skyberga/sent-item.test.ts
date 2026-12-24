// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decodeDriverAx } from './driver-window.ts'
import { appearedInSentItems, textFingerprint } from './step-draft.ts'
import { sightOf } from './window-view.ts'

const text = 'A number: 4821'
const hash = textFingerprint(text)
const message = { role: 'AXStaticText', label: text }
const row = { role: 'AXRow' }
const icon = { role: 'AXImage', label: 'Delivered' }

type Item = { role: string; label?: string; title?: string; description?: string; parent?: number }

function see(items: Item[], title = 'Bia - Chat', id = 42) {
  const snapshot = decodeDriverAx(
    {
      pid: 12,
      window_id: id,
      snapshot_id: 'read',
      total_element_count: items.length,
      elements: items.map(({ parent, ...item }, index) => ({
        ...item,
        element_index: index,
        depth: parent === undefined ? 0 : 1,
        parent_index: parent,
      })),
    },
    { appPid: 12, windowId: id },
    {
      frontmost: true,
      displayId: 'display',
      scale: 2,
      surfaceIdentity: 'chat',
      windowTitle: title,
      windowFrame: { x: 0, y: 0, width: 800, height: 600 },
      appName: 'Chat',
    },
    performance.now(),
  )

  assert.ok(snapshot)

  return sightOf(snapshot)
}

const appeared = (items: Item[], earlier: Item[] = [], title?: string, windowId?: number) => {
  const before = see(earlier)
  const after = see(items, title, windowId)

  assert.ok(!JSON.stringify(after.screen).includes(hash))
  assert.ok(!JSON.stringify(after.sentItems).includes(text))

  return appearedInSentItems(
    hash,
    before.window,
    { name: 'bia', before: before.sentItems },
    async () => after,
    async () => false,
  )
}

const delivered = [row, { ...message, parent: 0 }, { ...icon, parent: 0 }]

test('a message can carry a separate status on its own text, group or row', async () => {
  assert.equal(await appeared([{ ...message, description: 'Entregue' }]), true)
  assert.equal(await appeared([{ role: 'AXStaticText', label: 'Sent', title: text }]), true)
  assert.equal(
    await appeared([
      { role: 'AXGroup', description: 'Enviada' },
      { ...message, parent: 0 },
    ]),
    true,
  )
  assert.equal(await appeared(delivered), true)
  assert.equal(await appeared([{ role: 'AXButton', label: 'Sent: ' + text }]), true)
})

test('a receipt must belong to this new message, conversation and window', async () => {
  assert.equal(await appeared(delivered, delivered), false)
  assert.equal(await appeared(delivered, [message]), false)
  assert.equal(await appeared([...delivered, message], delivered), false)
  assert.equal(await appeared(delivered, [], 'Bia Helena - Chat'), false)
  assert.equal(await appeared(delivered, [], undefined, 43), false)
  assert.equal(await appeared([{ ...message, label: text + '0', description: 'Sent' }]), false)
  assert.equal(await appeared([{ ...message, description: 'Sent', parent: 7 }]), false)
  assert.equal(await appeared([...delivered, { ...message, description: 'Sent' }]), false)
})

test('an echo in a field, an incoming message and unrelated status labels prove nothing', async () => {
  for (const role of ['AXTextField', 'AXTextArea', 'AXSecureTextField', 'AXSearchField']) {
    assert.equal(await appeared([{ role }, { ...message, description: 'Sent', parent: 0 }]), false)
  }
  assert.equal(await appeared([message]), false)
  assert.equal(await appeared([{ ...message, description: 'Received' }]), false)
  assert.equal(await appeared([message, icon]), false)
  assert.equal(await appeared([row, { ...message, parent: 0 }, row, { ...icon, parent: 2 }]), false)
  assert.equal(
    await appeared([...delivered, { role: 'AXStaticText', label: 'Other', parent: 0 }]),
    false,
  )
  assert.equal(await appeared([...delivered, { ...icon, label: 'Failed', parent: 0 }]), false)
  assert.equal(await appeared([{ ...row, label: 'Received' }, ...delivered.slice(1)]), false)
  assert.equal(
    await appeared([
      { ...row, label: 'Received' },
      { ...message, label: 'Sent: ' + text, parent: 0 },
    ]),
    false,
  )
})
