// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { fakeMac, fakeSession } from './fake-mac.ts'
import { returnThatSends } from './return-question.ts'
import { readWorkSteps } from './work-step.ts'

import type { AxFacts } from './confirm-policy.ts'
import type { StepWindow } from './window-view.ts'

const enter = { action: 'keys', keys: 'return' }

/** The person's own text waits in Messenger, and the steps only open it and press Return. */
async function draftOfThePerson(yes: boolean) {
  const mac = fakeMac()
  const chat = mac.windows.Messenger!

  chat.controls[0]!.value = 'a draft nobody sent'
  chat.key = (now: typeof mac) => void now.sent.push(chat.controls[0]!.value!)
  mac.focusRole = () => 'AXTextField'
  const { steps, controller, hold } = await fakeSession(mac, { bar: false })
  const asked: string[] = []

  hold.subscribe((now) => {
    if (!now) return
    asked.push(now.kind)
    assert.deepEqual(mac.sent, [], 'nothing goes out before the answer')
    hold.shown(now.id, now.check)
    setTimeout(() => (yes ? hold.accept(now.id) : hold.cancel(now.id)), 20)
  })
  const id = randomUUID()
  const list = readWorkSteps([{ action: 'open_app', app: 'Messenger' }, enter])!

  steps.start(controller.grant()!, 'turn', id, list)
  const report = await steps.wait(id, 20_000)

  return { asked, sent: mac.sent, status: report?.status }
}

test('Return on a text the person left written asks first, and a no leaves it there', async () => {
  const no = await draftOfThePerson(false)

  assert.deepEqual(no, { asked: ['send'], sent: [], status: 'cancelled' })
  const yes = await draftOfThePerson(true)

  assert.deepEqual([yes.asked, yes.sent], [['send'], ['a draft nobody sent']])
})

test('only a Return in a field that may send is asked about', () => {
  const sends = (focus: AxFacts | null, bundleId = 'test.messenger', keys = 'return') =>
    returnThatSends(
      readWorkSteps([{ action: 'keys', keys }])![0]!,
      { bundleId } as StepWindow,
      () => focus,
    )?.ends ?? null

  assert.equal(sends({ role: 'AXTextArea' }), 'send')
  assert.equal(sends({ role: 'AXTextField', label: 'Message' }), 'send')
  assert.equal(sends({ role: 'AXComboBox' }), 'send')
  assert.equal(sends({ role: 'AXTextField', label: 'x'.repeat(1000) }), 'send')
  assert.equal(sends({ role: 'AXTextArea', label: 'Write\nhere' }), 'send')
  assert.equal(sends({ role: 'AXTextField', label: 'Search' }), null)
  assert.equal(sends({ role: 'AXTextField', nameField: true }, 'com.apple.finder'), null)
  assert.equal(sends({ role: 'AXTextField' }, 'com.apple.finder'), null)
  assert.equal(sends({ role: 'AXButton', label: 'OK' }), null)
  assert.equal(sends({ role: 'AXTextArea' }, 'com.apple.Notes'), null)
  assert.equal(sends({ role: 'AXTextArea' }, undefined, 'tab'), null)
  assert.equal(sends(null), null)
})
