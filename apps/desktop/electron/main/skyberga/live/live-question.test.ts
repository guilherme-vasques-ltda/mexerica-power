// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'

import { createHold } from '../../mexerica/skyberga/hold.ts'
import { createLiveQuestion } from './live-question.ts'
import { toolDone } from './live-transport.ts'

import type { AxFacts } from '../../mexerica/skyberga/confirm-policy.ts'
import type { LiveDirectStep } from '../../mexerica/skyberga/live-actions.ts'
import type { StepWindow } from '../../mexerica/skyberga/window-view.ts'
import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.5.ts'

const grant: SkybergaGrant = {
  userId: 'u',
  deviceId: 'd',
  conversationId: 'chat',
  sessionId: 'session',
  generation: 1,
  mode: 'act',
}

function rig(front = 'com.example.chat', focus: AxFacts | null = null) {
  const hold = createHold(
    { subscribe: () => () => {} },
    { checkpoint: async () => ({ grant, lookAgain: false }) },
  )
  const asked: string[] = []
  const done: LiveDirectStep[] = []
  const question = createLiveQuestion(
    hold,
    () => ({ bundleId: front }) as StepWindow,
    () => focus,
    30,
  )

  hold.subscribe((value) => {
    if (!value) return
    asked.push(value.kind)
    hold.shown(value.id, value.check)
  })
  const direct = question.guard(async (step) => {
    done.push(step)

    return toolDone
  })

  return {
    asked,
    done,
    question,
    /** The person clicks the button. */
    confirm: () => hold.accept(hold.current()!.id),
    run: (step: LiveDirectStep) => direct(step, grant, new AbortController().signal),
  }
}

test('a spoken no counts only after a silence, and what came before the question does not', async () => {
  const r = rig()

  r.question.hear('user', 'apaga isso')
  const first = r.run({ action: 'keys', keys: 'cmd+delete' })

  await sleep(5)
  assert.ok(r.question.asking())
  r.question.hear('user', 'apaga isso')
  await sleep(60)
  assert.ok(r.question.asking())
  r.question.hear('user', 'apaga isso não')
  assert.deepEqual(await first, { ok: false, reason: 'cancelled' })
  const second = r.run({ action: 'keys', keys: 'cmd+delete' })

  await sleep(5)
  r.question.hear('model', 'não')
  r.question.hear('user', 'sim')
  r.question.hear('user', 'sim, mas o outro')
  assert.deepEqual(await second, { ok: false, reason: 'cancelled' })
  assert.deepEqual(r.done, [])
  r.question.dispose()
})

test('a Return asks right after a text in a chat, and nowhere else', async () => {
  const chat = rig()

  await chat.run({ action: 'keys', keys: 'return' })
  assert.deepEqual(chat.asked, [])
  chat.question.typed('AXTextArea', 'Message', 'oi')
  const sent = chat.run({ action: 'keys', keys: 'return' })

  await sleep(5)
  chat.question.hear('user', 'não')
  assert.equal((await sent).ok, false)
  assert.deepEqual(chat.asked, ['send'])
  const notes = rig('com.apple.notes')

  notes.question.typed('AXTextArea', 'Body', 'oi')
  await notes.run({ action: 'keys', keys: 'return' })
  await notes.run({ action: 'menu', menu: 'File > New Note' })
  await notes.run({ action: 'window_scroll', direction: 'down', amount: 3 })
  assert.deepEqual(notes.asked, [])
})

test('a key on a button that sends or deletes is asked about, and on any other it is not', async () => {
  for (const [label, kind] of [
    ['Enviar', 'send'],
    ['Apagar', 'delete'],
  ] as const)
    for (const keys of ['return', 'space']) {
      const r = rig(undefined, { role: 'AXButton', label })
      const pressed = r.run({ action: 'keys', keys })

      await sleep(5)
      assert.deepEqual([r.asked, r.done], [[kind], []])
      r.question.hear('user', 'não')
      assert.equal((await pressed).ok, false)
      assert.deepEqual(r.done, [])
    }
  const ordinary = rig(undefined, { role: 'AXButton', label: 'Abrir' })

  assert.equal((await ordinary.run({ action: 'keys', keys: 'space' })).ok, true)
  assert.deepEqual(ordinary.asked, [])
})

test('a Return in a field Live did not write in is asked about too, and one in a search box is not', async () => {
  const enter = { action: 'keys', keys: 'return' } as const
  const chat = rig(undefined, { role: 'AXTextArea', label: 'Message' })
  const sent = chat.run(enter)

  await sleep(5)
  assert.deepEqual([chat.asked, chat.done], [['send'], []])
  chat.question.hear('user', 'não')
  assert.equal((await sent).ok, false)
  assert.deepEqual(chat.done, [])

  for (const [front, focus] of [
    [undefined, { role: 'AXTextField', label: 'Search' }],
    [undefined, { role: 'AXButton', label: 'OK' }],
    ['com.apple.Notes', { role: 'AXTextArea' }],
  ] as const) {
    const r = rig(front, focus)

    assert.equal((await r.run(enter)).ok, true)
    assert.deepEqual(r.asked, [])
  }
})
