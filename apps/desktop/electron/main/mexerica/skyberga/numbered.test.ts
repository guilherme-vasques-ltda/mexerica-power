// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { fakeMac, fakeSession } from './fake-mac.ts'
import { jumpClock } from '../../../../test-fixtures/clock/jump-clock.ts'
import { endingOfLabel } from './label-ending.ts'
import { isOn } from './numbered.ts'
import { readWorkSteps } from './work-step.ts'

import type { FakeMac } from './fake-mac.ts'

jumpClock()

const ORDERS = [
  ['Blue shirt', 'March 21'],
  ['Blue cap', 'March 14'],
  ['Blue cap', 'March 2'],
  ['Red mug', 'March 2'],
]
const cancel = (n?: number) => ({ action: 'click', role: 'AXButton', label: 'Cancel', n })

/** Orders one under the other, each with a button of the same name. */
async function orders(change: (mac: FakeMac) => void = () => {}) {
  const mac = fakeMac()

  mac.front = 'Safari'
  mac.windows.Safari!.controls = ORDERS.flatMap(([item, day]) => [
    { role: 'AXStaticText', label: item },
    { role: 'AXStaticText', label: day },
    {
      role: 'AXButton',
      label: 'Cancel',
      press: (mac: FakeMac) => {
        mac.sent.push(`${item!} ${day!}`)
        mac.windows.Safari!.controls.push({ role: 'AXStaticText', label: 'Cancelled' })
      },
    },
  ])
  change(mac)
  const session = await fakeSession(mac)
  let count = 0
  const all = async (raw: object[]) => {
    const id = `work-${String(++count)}`

    session.steps.start(
      session.controller.grant()!,
      'turn',
      id,
      readWorkSteps(JSON.parse(JSON.stringify(raw)))!,
    )

    return session.steps.wait(id, 20_000)
  }

  return { mac, all }
}

test('a number picks one of several buttons with the same name', async () => {
  for (const [at, [item, day]] of ORDERS.entries()) {
    const { mac, all } = await orders()
    const seen = (await all([]))?.screen?.controls.filter(({ role }) => role === 'AXButton')

    assert.deepEqual(
      seen?.map(({ n }) => n),
      [101, 102, 103, 104],
    )
    const result = await all([cancel(seen![at]!.n)])

    assert.equal(result?.status, 'done', JSON.stringify(result?.steps))
    assert.deepEqual(mac.sent, [`${item!} ${day!}`])
  }
})

test('without the number nothing is pressed, and neither with one never shown', async () => {
  const { mac, all } = await orders()

  await all([])
  assert.equal((await all([cancel()]))?.status, 'failed')
  assert.equal((await all([cancel(190)]))?.status, 'failed')
  assert.deepEqual(mac.sent, [])
})

test('a number does not follow the list when it changes before the click', async () => {
  for (const change of [
    (mac: FakeMac) => mac.windows.Safari!.controls.splice(0, 3),
    (mac: FakeMac) =>
      mac.windows.Safari!.controls.push(...mac.windows.Safari!.controls.splice(0, 3)),
    (mac: FakeMac) => (mac.windows.Safari!.controls[3]!.label = 'Green cap'),
  ]) {
    const { mac, all } = await orders()

    await all([])
    change(mac)
    assert.equal((await all([cancel(102)]))?.status, 'failed')
    assert.deepEqual(mac.sent, [])
  }
})

test('an option says whether it is on, and its value wins', () => {
  assert.equal(isOn('AXRadioButton', { value: '1', selected: false }), true)
  assert.equal(isOn('AXCheckBox', { value: '0', selected: true }), false)
  assert.equal(isOn('AXSwitch', { selected: true }), true)
  assert.equal(isOn('AXCheckBox', {}), undefined)
  assert.equal(isOn('AXButton', { value: '1' }), undefined)
})

test('the name of a file is not what its menu item does', () => {
  for (const name of [
    'convidados.txt',
    'lista de convidados.txt',
    'pagamentos.xlsx',
    'invites.pdf',
  ])
    assert.equal(endingOfLabel(name, 'AXMenuItem'), null, name)
  for (const name of [
    'Enviar convidados.txt',
    'Send list.pdf',
    'Enviar',
    'Pagar R$ 50.00',
    'Share',
  ])
    assert.equal(endingOfLabel(name, 'AXMenuItem'), 'send', name)
  assert.equal(endingOfLabel('Delete notes.txt', 'AXMenuItem'), 'delete')
})
