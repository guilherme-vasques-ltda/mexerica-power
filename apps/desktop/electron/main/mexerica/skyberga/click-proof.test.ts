// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { fakeMac, fakeSession } from './fake-mac.ts'
import { readWorkSteps } from './work-step.ts'

type Shown = { role: string; label?: string }[]

const renames =
  (at: number, label: string) =>
  (controls: Shown): void => {
    controls[at]!.label = label
  }

/** Presses "Go" in `app`, where the press does `effect` to what the window shows. */
async function press(app: 'Safari' | 'Messenger', effect: (controls: Shown) => void) {
  const mac = fakeMac()
  const window = mac.windows[app]!

  window.controls = [
    { role: 'AXStaticText', label: 'Offer: shoes' },
    { role: 'AXButton', label: 'Go', press: () => effect(window.controls) },
  ]
  mac.front = app
  const { steps, controller } = await fakeSession(mac)
  const id = randomUUID()
  const list = readWorkSteps([{ action: 'click', role: 'AXButton', label: 'Go' }])!

  steps.start(controller.grant()!, 'turn', id, list)

  return (await steps.wait(id, 20_000))?.steps[0]?.status
}

test('on a page, a text that only changed in its place may be an advert, and proves no click', async () => {
  assert.equal(await press('Safari', renames(0, 'Offer: bag')), 'unconfirmed')
  assert.equal(await press('Safari', () => {}), 'unconfirmed')
})

test('what came, the button itself, and a text in an app still prove it', async () => {
  const came = (controls: Shown): void => {
    controls.push({ role: 'AXStaticText', label: 'Booked' })
  }

  assert.equal(await press('Safari', came), 'done')
  assert.equal(await press('Safari', renames(1, 'Gone')), 'done')
  assert.equal(await press('Messenger', renames(0, 'Offer: bag')), 'done')
})
