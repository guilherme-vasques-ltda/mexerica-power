// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { skybergaFixtures } from '../../../../../../packages/skyberga/src/fixtures.ts'

import { createActionRunner } from './action-runner.ts'
import { createAxResolver } from './ax-resolver.ts'

import type { ActionIntent } from '../../../../../../packages/skyberga/src/v1.2.ts'

const { overlay: target, sessionId, generation } = skybergaFixtures.awaiting_approval

/** Whether a click read in one tab is made ready when the window shows another one by then. */
async function readies(mode: 'act' | 'background', read?: string, now?: string, held = false) {
  let discarded = 0
  const intent = {
    action: 'click',
    args: { button: 'left' },
    browser: null,
    requestId: 'one',
    grant: { deviceId: 'mac', userId: 'ana', conversationId: 'chat', sessionId, generation, mode },
    target,
  } as ActionIntent
  const runner = createActionRunner({
    browser: {} as never,
    current: () => true,
    admit: () => ({ kind: 'allowed' }),
    resolver: createAxResolver(async () => ({ ok: false, reason: 'consent_required' })),
    monotonicNow: () => 1000,
    highlight: async () => () => true,
    snapshot: async () =>
      ({
        snapshot_id: 'one',
        observedAt: 1000,
        pid: target.appPid,
        window_id: target.windowId,
        frontmost: true,
        surfaceIdentity: 'same',
        windowFrame: target.bounds,
        displayId: target.displayId,
        scale: target.scale,
        appName: 'Safari',
        windowTitle: 'Ponto',
        tab: read,
        nodes: [
          {
            index: 0,
            parent_index: null,
            depth: 0,
            frame: target.bounds,
            role: target.semantic.role,
            label: target.semantic.redactedLabel,
            element_token: 'one:0',
          },
        ],
      }) as never,
    prepare: async () => ({
      child: {} as never,
      tab: now,
      write: async () => 'sent',
      verify: async () => 'verified',
      discard() {
        discarded++
      },
    }),
  })
  const { signal } = new AbortController()
  const found = await runner.resolve(intent, signal)

  assert.ok(found && 'intent' in found)
  const ready = await runner.prepareDispatch({ ...found, held }, signal)

  return [ready !== null, discarded]
}

test('a window behind is only written to in the tab that was read', async () => {
  const tab = '1/helper:1:1'

  assert.deepEqual(await readies('background', tab, tab), [true, 0])
  assert.deepEqual(await readies('background', tab, '1/helper:1:3'), [true, 0])
  for (const now of ['1/helper:2:2', '1/another:1:1', undefined])
    assert.deepEqual(await readies('background', tab, now), [false, 1])
  // The button after a password, also with its window in front.
  for (const now of ['1/helper:2:2', undefined])
    assert.deepEqual(await readies('act', tab, now, true), [false, 1])
  // An app with no tabs, and a window in front, which is compared elsewhere.
  assert.deepEqual(await readies('background'), [true, 0])
  assert.deepEqual(await readies('act', tab), [true, 0])
})
