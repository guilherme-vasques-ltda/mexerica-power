// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A button that acts with nothing to see on the screen: in doubt, it is never pressed again alone.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { fakeMac, fakeSession } from './fake-mac.ts'
import { readWorkSteps } from './work-step.ts'

type Press = { name?: string; key?: string; turn?: string }

const click = (name: string, turn?: string): Press => ({ name, turn })
const key = (keys: string, turn?: string): Press => ({ key: keys, turn })

/**
 * Presses `label` in each of these ways, and tells why each was refused and how many presses came.
 * `silent` is the one reading of the cursor that gets no answer.
 */
async function presses(label: string, ways: Press[], { tells = false, silent = 0 } = {}) {
  const mac = fakeMac()
  const safari = mac.windows.Safari!
  const { controls } = safari
  let pressed = 0

  let readings = 0
  const press = () => {
    pressed++
    if (tells) controls.push({ role: 'AXStaticText', label: `Receipt ${String(pressed)}` })
  }

  controls.push({ role: 'AXButton', label, press })
  safari.key = press
  mac.front = 'Safari'
  // The cursor is on the button, where a key presses it too.
  mac.focusOf = () => (++readings === silent ? null : { role: 'AXButton', label })
  const { steps, controller, hold, purchase } = await fakeSession(mac, { bar: false })

  hold.subscribe((now) => {
    if (!now) return
    hold.shown(now.id, now.check)
    setTimeout(() => hold.accept(now.id), 10)
  })
  purchase.asked('buy this')
  const reasons: (string | undefined)[] = []

  for (const { name, key: keys, turn = 'one' } of ways) {
    const id = randomUUID()
    const step = name
      ? { action: 'click', role: 'AXButton', label: name }
      : { action: 'keys', keys }

    steps.start(controller.grant()!, turn, id, readWorkSteps([step])!)
    reasons.push((await steps.wait(id, 30_000))?.steps.at(-1)?.reason)
  }

  return { pressed, reasons }
}

for (const label of ['Send', 'Delete', 'Buy now', 'Approve', 'Autorizar (3)', 'Decline'])
  test(`"${label}" with nothing to see is pressed once in a request`, async () => {
    const { pressed, reasons } = await presses(label, [click(label), click(label), key('return')])

    assert.equal(pressed, 1)
    assert.deepEqual(reasons.slice(1), ['already_handled', 'already_handled'])
  })

const whole = 'Approve request'
const again: [string, string, Press[]][] = [
  ['part of the name and then all of it', whole, [click('Approve'), click(whole)]],
  ['all of the name and then part of it', whole, [click(whole), click('Approve')]],
  ['part of the name and then a Return', whole, [click('Approve'), key('return')]],
  ['a Return twice', 'Approve', [key('return'), key('return')]],
  ['a Return and then a click', 'Approve', [key('return'), click('Approve')]],
  ['a Space and then a click', 'Approve', [key('space'), click('Approve')]],
  ['a Return twice on what deletes', 'Delete', [key('return'), key('return')]],
]

for (const [name, label, ways] of again)
  test(`${name}: the second one does not go out`, async () => {
    const [first, second] = (await presses(label, ways)).reasons

    assert.notEqual(first, 'already_handled')
    assert.equal(second, 'already_handled')
  })

test('one reading of the cursor without an answer never lets a second press out', async () => {
  const [enter, once] = [key('return'), click('Approve')]
  const pairs = [
    [enter, enter],
    [key('space'), key('space')],
    [enter, once],
    [once, enter],
  ]
  const places = Array.from({ length: 9 }, (_, index) => index + 1)
  const counts = await Promise.all(
    pairs.flatMap((pair) => places.map((silent) => presses('Approve', pair, { silent }))),
  )

  assert.deepEqual(
    counts.filter(({ pressed }) => pressed > 1),
    [],
  )
  assert.ok(counts.some(({ pressed }) => pressed === 1))
})

test('a new request of the person, an approval that was seen and another button go on', async () => {
  const twice = async (label: string, turns: [string, string], tells = false) =>
    (
      await presses(
        label,
        turns.map((turn) => click(label, turn)),
        { tells },
      )
    ).pressed

  assert.equal(await twice('Approve', ['one', 'two']), 2)
  assert.equal(await twice('Approve', ['one', 'one'], true), 2)
  assert.equal(await twice('Next', ['one', 'one']), 2)
})
