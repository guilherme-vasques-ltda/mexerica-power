// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createDriverWindowObserver, decodeDriverAx } from './driver-window.ts'
import { appearedInSentItems, textFingerprint } from './step-draft.ts'
import { sightOf } from './window-view.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.3.ts'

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
        frame:
          parent === undefined
            ? { x: 100, y: 40, w: 310, h: 40 }
            : {
                x: item.role === 'AXImage' ? 380 : 110,
                y: 46,
                w: item.role === 'AXImage' ? 18 : 250,
                h: 24,
              },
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

const group = {
  role: 'AXGroup',
  label: 'Delivered',
  depth: 1,
  frame: { x: 80, y: 50, w: 380, h: 40 },
}
const body = { ...message, depth: 2, frame: { x: 80, y: 56, w: 360, h: 28 } }

async function passive(observations: object[], extra = {}) {
  const read = createDriverWindowObserver(
    async (_, args) => {
      assert.ok(!JSON.stringify(args).includes(hash))

      return {
        structuredContent: {
          pid: 12,
          window_id: 42,
          snapshot_id: 'test',
          elements: [],
          total_element_count: 0,
          observations,
          ...extra,
        },
      }
    },
    () => ({
      frontmost: true,
      displayId: 'display',
      scale: 2,
      surfaceIdentity: 'chat',
      windowTitle: 'Bia - Chat',
      windowFrame: { x: 0, y: 0, width: 800, height: 600 },
      appName: 'Chat',
    }),
  )
  const probe = { expected: hash }
  const state = await read(
    { grant: { sessionId: 'session' } as SkybergaGrant, target: { appPid: 12, windowId: 42 } },
    new AbortController().signal,
    probe,
  )

  assert.ok(state)
  const sight = sightOf(state, probe)

  assert.ok(!JSON.stringify(state).includes(text))
  assert.ok(!JSON.stringify(state).includes(hash))
  assert.ok(!JSON.stringify(sight.screen).includes(text))
  assert.ok(!JSON.stringify(probe).includes(text))
  assert.ok(!JSON.stringify(probe).includes('private'))
  assert.deepEqual(
    state.nodes.map((node) => node.role),
    'elements' in extra ? ['AXWindow'] : [],
  )
  assert.deepEqual(sight.screen.controls, [])

  return sight
}

test('read-only Mac text proves a send only inside its own new outgoing group, without becoming a target', async () => {
  const before = await passive([])
  const after = await passive([group, body])
  const matches = (next: typeof after, prior = before) =>
    appearedInSentItems(
      hash,
      prior.window,
      { name: 'bia', before: prior.sentItems },
      async () => next,
      async () => false,
    )

  assert.equal(await matches(after), true)
  assert.equal(await matches(after, after), false)
  assert.equal(await matches(after, await passive([body])), false)
  assert.equal(await matches(after, await passive([], { observations_truncated: true })), false)
  assert.equal(await matches(await passive([group, body], { observations_truncated: true })), false)
  for (const rows of [
    [{ ...group, label: 'Received' }, body],
    [group, { ...body, label: 'Other', value: text }],
    [group, { ...body, depth: 1 }],
    [group, { ...body, frame: { ...body.frame, x: 500 } }],
    [group, { ...body, parent_index: 9 }],
    [group, { ...body, in_web_content: true }],
    [{ role: 'AXTextArea', depth: 0, label: 'Editor' }, group, body],
    [group, { ...body, role: 'AXTextField', value: 'private' }],
    [group, { ...body, role: 'AXSecureTextField' }],
    [group, body, { ...body, label: 'Other' }],
    [group, { role: 'AXStaticText', value: text, depth: 2, frame: body.frame }],
    [group, body, group, body],
  ])
    assert.equal(await matches(await passive(rows)), false)
})

test('a Mac may repeat a static label on an identical wrapper one level above it', async () => {
  const base = {
    elements: [{ role: 'AXWindow', depth: 0, element_index: 0 }],
    total_element_count: 1,
  }
  const group = {
    role: 'AXGroup',
    label: 'Delivered',
    depth: 1,
    parent_index: 0,
    frame: { x: 260, y: 327, w: 390, h: 36 },
  }
  const wrapper = {
    role: 'AXUnknown',
    label: text,
    depth: 2,
    parent_index: 0,
    frame: { x: 261, y: 336, w: 378, h: 28 },
  }
  const body = { ...wrapper, role: 'AXStaticText', depth: 3 }
  const separate = {
    role: 'AXStaticText',
    depth: 1,
    label: 'Delivered',
    parent_index: 0,
    frame: { x: 261, y: 369, w: 378, h: 22 },
  }
  const before = await passive([], base)
  const proves = async (rows: object[]) => {
    const after = await passive([...rows, separate], base)

    return appearedInSentItems(
      hash,
      before.window,
      { name: 'bia', before: before.sentItems },
      async () => after,
      async () => false,
    )
  }

  assert.equal(await proves([group, wrapper, body]), true)
  assert.equal(await proves([{ ...group, label: 'Received' }, wrapper, body]), false)
  assert.equal(await proves([group, wrapper]), false)
  assert.equal(await proves([group, { ...wrapper, label: 'Different' }, body]), false)
  assert.equal(await proves([group, { ...wrapper, role: 'AXTextField' }, body]), false)
  assert.equal(
    await proves([group, { ...wrapper, frame: { ...wrapper.frame, x: 300 } }, body]),
    false,
  )
  assert.equal(await proves([{ ...group, frame: { ...group.frame, h: 35 } }, wrapper, body]), false)
  assert.equal(await proves([group, { ...wrapper, parent_index: 1 }, body]), false)
})
