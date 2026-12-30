import assert from 'node:assert/strict'
import { test } from 'node:test'

import { SkybergaSessionController } from './session-controller.ts'

import type { SessionCommand } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { Surface } from './safety-gate.ts'

const owner = { deviceId: 'desk', userId: 'person', conversationId: 'chat' }
const MARK = '0F0E0D0C-0B0A-4908-8706-050403020100'
const page = (title: string, more: Partial<Surface> = {}): Surface => ({
  appPid: 42,
  windowId: 7,
  identity: `42:100:1:7:${title}`,
  startTime: '100:1',
  bundleId: 'com.apple.Safari',
  appName: 'Safari',
  windowTitle: title,
  pages: ['https://mail.example/'],
  tab: `${MARK}:1`,
  category: 'ordinary',
  focused: true,
  ...more,
})

async function rig({ before = page('Inbox'), after = page('Inbox') } = {}) {
  const set = { front: after as Surface | null, hold: undefined as Promise<void> | undefined }
  const sent: number[][] = []
  const controller = new SkybergaSessionController({
    enabled: () => true,
    blockingReason: () => null,
    captureGate: (_grant, seen) => {
      const surface = seen === undefined ? set.front : seen

      return surface ? { kind: 'allowed', surface } : { kind: 'comm_error' }
    },
    actionGate: () => ({ kind: 'allowed' }),
    observe: async () => null,
    dispatch: async () => 'not_dispatched',
    interrupt: async () => true,
    look: async () => {
      await set.hold

      return set.front
    },
    capturePointing: async (recipient) => ({
      bytes: Uint8Array.from([1, 2, 3]),
      seen: after as never,
      selection: {
        windowId: 7,
        appPid: 42,
        displayId: '1',
        bounds: { x: 1, y: 1, width: 100, height: 100 },
        scale: 1,
        selectionId: 'selection',
        createdAt: Date.now(),
        recipientName: recipient.name,
        redactionCount: 0,
        ax: null,
        cropPreviewRef: 'crop-probe',
        confirmation: 'pending',
      },
    }),
    confirmCrop: (_recipient, bytes) => {
      sent.push([...bytes])
    },
  })
  const command = (type: string, more = {}) => {
    const { sessionId, generation } = controller.snapshot(owner)!

    return controller.command(owner, { type, sessionId, generation, ...more } as SessionCommand)
  }

  await controller.command(owner, { type: 'start', conversationId: 'chat' })
  controller.setPointingRecipient({ id: 'chat', name: 'Skyberga' })
  controller.beginPointing()
  const taken = await controller.capturePointing({ seen: before })

  return {
    set,
    taken,
    state: () => controller.snapshot(owner)?.state,
    sent,
    command,
    preview: () => controller.readCropPreview(owner, 'crop-probe', set.front),
    answer: (confirmed = true) =>
      command('confirmPointingCrop', { selectionId: 'selection', confirmed }),
    close: () => controller.shutdown(),
  }
}

test('a new title in the same tab keeps the crop, to be seen and to be sent', async () => {
  const r = await rig()

  r.set.front = page('(1) Inbox')
  assert.deepEqual([...r.preview()!], [1, 2, 3])
  assert.equal((await r.answer()).ok, true)
  assert.deepEqual(r.sent, [[1, 2, 3]])
  await r.close()
})

test('another tab, page, window or process, or a tab with no number, is refused', async () => {
  for (const front of [
    page('Bank', { tab: `${MARK}:2` }),
    page('Bank', { tab: MARK.replace('0F', '1F') + ':1' }),
    page('Bank', { tab: undefined }),
    page('Bank', { tab: '' }),
    page('Bank', { pages: ['https://other.example/'] }),
    page('Bank', { pages: undefined }),
    page('Bank', { startTime: '200:1' }),
    page('Bank', { windowId: 8 }),
    page('Bank', { appPid: 43 }),
    null,
  ]) {
    const seen = await rig()

    seen.set.front = front
    assert.equal(seen.preview(), null)
    await seen.close()
    const sent = await rig()

    sent.set.front = front
    assert.equal((await sent.answer()).ok, false)
    assert.deepEqual(sent.sent, [])
    await sent.close()
  }
})

test('the number counts only when it was the same on both sides of the picture', async () => {
  for (const before of [page('Inbox', { tab: `${MARK}:2` }), page('Inbox', { tab: undefined })]) {
    const r = await rig({ before })

    r.set.front = page('(1) Inbox')
    assert.equal((await r.answer()).ok, false)
    assert.deepEqual(r.sent, [])
    await r.close()
  }
})

test('a title that changes while the picture is taken leaves no crop, even in the same tab', async () => {
  const same = await rig()
  const changed = await rig({ after: page('(1) Inbox') })

  assert.equal(same.taken, true)
  assert.equal(same.state(), 'confirming_crop')
  assert.equal(changed.taken, false)
  assert.notEqual(changed.state(), 'confirming_crop')
  assert.equal(changed.preview(), null)
  await same.close()
  await changed.close()
})

test('two Returns send once, and leaving or discarding during the look sends nothing', async () => {
  for (const during of ['confirm', 'discard', 'pause', 'stop', 'tab'] as const) {
    const r = await rig()
    let go = () => {}

    r.set.hold = new Promise((resolve) => {
      go = resolve
    })
    const first = r.answer()
    const other =
      during === 'confirm'
        ? r.answer()
        : during === 'discard'
          ? r.answer(false)
          : during === 'tab'
            ? undefined
            : r.command(during)

    if (during === 'tab') r.set.front = page('Bank', { tab: `${MARK}:2` })
    go()
    assert.equal((await first).ok, during === 'confirm', during)
    await other
    assert.equal(r.sent.length, during === 'confirm' ? 1 : 0, during)
    await r.close()
  }
})
