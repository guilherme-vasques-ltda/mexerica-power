// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A button that acts with nothing to see on the screen: in doubt, it is never pressed again alone.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { fakeMac, fakeSession } from './fake-mac.ts'
import { readWorkSteps } from './work-step.ts'

/** Asks for the same press in each of these requests, and counts the ones that arrived. */
async function presses(label: string, requests: string[], tells = false, key = false) {
  const mac = fakeMac()
  const controls = mac.windows.Safari!.controls
  let pressed = 0

  controls.push({
    role: 'AXButton',
    label,
    press: () => {
      pressed++
      if (tells) controls.push({ role: 'AXStaticText', label: `Receipt ${String(pressed)}` })
    },
  })
  mac.front = 'Safari'
  // A press leaves the cursor on the button, and a Return there presses it too.
  if (key) {
    mac.focusOf = () => ({ role: pressed ? 'AXButton' : 'AXWebArea', label: pressed ? label : '' })
  }
  const { steps, controller, hold, purchase } = await fakeSession(mac, { bar: false })

  hold.subscribe((now) => {
    if (!now) return
    hold.shown(now.id, now.check)
    setTimeout(() => hold.accept(now.id), 10)
  })
  purchase.asked('buy this')
  const reasons: (string | undefined)[] = []

  for (const turn of requests) {
    const id = randomUUID()

    steps.start(
      controller.grant()!,
      turn,
      id,
      readWorkSteps([
        key && reasons.length
          ? { action: 'keys', keys: 'return' }
          : { action: 'click', role: 'AXButton', label },
      ])!,
    )
    reasons.push((await steps.wait(id, 30_000))?.steps.at(-1)?.reason)
  }

  return { pressed, reasons }
}

for (const label of ['Send', 'Delete', 'Buy now', 'Approve', 'Autorizar (3)', 'Decline'])
  test(`"${label}" with nothing to see is pressed once in a request`, async () => {
    const { pressed, reasons } = await presses(label, ['one', 'one', 'one'])

    assert.equal(pressed, 1)
    assert.deepEqual(reasons.slice(1), ['already_handled', 'already_handled'])
  })

test('a Return with the cursor still on that button does not press it again either', async () => {
  const second = async (label: string) =>
    (await presses(label, ['one', 'one'], false, true)).reasons[1]

  assert.equal(await second('Send'), 'already_handled')
  assert.equal(await second('Approve'), 'already_handled')
  assert.equal(await second('Next'), undefined)
})

test('a new request of the person, an approval that was seen and another button go on', async () => {
  assert.equal((await presses('Approve', ['one', 'two'])).pressed, 2)
  assert.equal((await presses('Approve', ['one', 'one'], true)).pressed, 2)
  assert.equal((await presses('Next', ['one', 'one'])).pressed, 2)
})
