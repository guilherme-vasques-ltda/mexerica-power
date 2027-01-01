// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { engineAction, x11Ax } from './x11-driver.ts'

import type { CuaHost } from '../../local-runtime/cua-host.ts'

test('X11 keeps input tokens, removes password data and starts at the first visible level', () => {
  const frame = { x: 12, y: 80, w: 120, h: 22 }
  const sample = x11Ax({
    elements: [
      { role: 'text', depth: 2, element_index: 0, label: 'Name', element_token: 's1:0' },
      {
        role: 'password text',
        depth: 2,
        element_index: 1,
        label: 'Secret',
        element_token: 's1:1',
        frame,
      },
      { role: 'push button', depth: 2, element_index: 2, label: 'Save' },
      { role: 'text', depth: 3, parent_index: 2, element_index: 3 },
    ],
  })

  assert.deepEqual(sample?.elements[0], {
    role: 'AXTextField',
    depth: 0,
    element_index: 0,
    label: 'Name',
    element_token: 's1:0',
  })
  assert.deepEqual(sample?.elements[1], {
    role: 'AXSecureTextField',
    depth: 0,
    parent_index: undefined,
    element_index: 1,
    frame,
  })
  assert.deepEqual(sample?.elements[2], {
    role: 'AXButton',
    depth: 0,
    element_index: 2,
    label: 'Save',
  })
  assert.deepEqual(sample?.elements[3], {
    role: 'AXTextField',
    depth: 3,
    parent_index: 2,
    element_index: 3,
  })
})

test('the guarded X11 driver writes once, in its own window, and needs a readback to confirm typing', async () => {
  const args = {
    session: 's',
    pid: 11,
    window_id: 91,
    element_token: 's1:0',
    text: 'café',
    literal: true,
  }
  const signal = new AbortController().signal
  const sent: unknown[] = []
  const evidence = [{ kind: 'value_readback' }]
  const driver = {
    child: {} as CuaHost['child'],
    run: async (call, _signal, _ask, allowed) => {
      if (allowed?.()) sent.push(call.arguments)

      return {
        content: [],
        structuredContent: { effect: 'confirmed', evidence },
      }
    },
  } satisfies Pick<CuaHost, 'child' | 'run'>
  const prepare = () =>
    engineAction(driver, { tool: 'type_text', args }, signal, performance.now() + 900)
  const refused = prepare()

  assert.equal(await refused?.write(() => false), 'not_dispatched')
  assert.equal(sent.length, 0)
  const request = prepare()

  assert.equal(request?.child, driver.child)
  await request?.write(() => true)
  await request?.write(() => true)
  assert.deepEqual(sent, [{ ...args, delivery_mode: 'background' }])
  assert.deepEqual(await request?.verify(null, signal), {
    verification: 'verified',
    evidence: { via: 'ax-value', verified: true, observedSummary: 'value_changed' },
  })
  evidence.length = 0
  const unknown = prepare()

  await unknown?.write(() => true)
  assert.deepEqual(await unknown?.verify(null, signal), {
    verification: 'unknown',
    evidence: { via: 'ax-value', verified: false, observedSummary: 'unconfirmed' },
  })
})
