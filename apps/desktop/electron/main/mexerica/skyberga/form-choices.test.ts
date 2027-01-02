// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A form filled in several calls, with its options chosen in between: the button still asks and goes.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { fakeMac, fakeSession } from './fake-mac.ts'
import { textFingerprint } from './step-draft.ts'
import { readWorkSteps } from './work-step.ts'

import type { FakeMac } from './fake-mac.ts'

const FIELDS = ['Name', 'Email'].map((label) => ({
  action: 'type',
  role: 'AXTextField',
  label,
  text: 'Ana',
}))
const SEND = { action: 'click', role: 'AXButton', label: 'Reservar', ends: 'send', what: 'form' }
const radio = { action: 'click', role: 'AXRadioButton', label: 'sábado' }
const box = { action: 'click', role: 'AXCheckBox', label: 'perto da janela' }

async function run(calls: object[][], chosen: (mac: FakeMac) => void = () => {}) {
  const mac = fakeMac()
  const safari = mac.windows.Safari!
  const option = (role: string, label: string) => ({
    role,
    label,
    on: false,
    press: (now: FakeMac) => {
      const all = now.windows.Safari!.controls
      const at = all.find((one) => one.label === label)!

      // As on a page: a radio button pressed is chosen, and a box changes.
      at.on = role === 'AXRadioButton' || !at.on
      all.push({ role: 'AXStaticText', label: `${label} ok`, inside: 0 })
      chosen(now)
    },
  })

  mac.front = 'Safari'
  safari.tab = '100:0/helper:1:1'
  // As Safari reads a page: all of it is inside its web area, which tells an option from a tab.
  safari.controls.unshift({ role: 'AXWebArea', label: 'Reserva' })
  safari.controls.push(
    option('AXRadioButton', 'sábado'),
    option('AXCheckBox', 'perto da janela'),
    option('AXButton', 'Próximo'),
    option('AXButton', 'Agora não'),
    {
      role: 'AXButton',
      label: 'Reservar',
      press: (now) => {
        now.sent.push('Reservar')
        now.windows.Safari!.controls.push({ role: 'AXStaticText', label: 'Received', inside: 0 })
      },
    },
  )
  for (const control of safari.controls.slice(1)) control.inside = 0
  // As the helper does: each field still has to show what was typed in it.
  mac.checkDraft = ({ text }) =>
    FIELDS.every(({ label }) => {
      const field = mac.windows.Safari!.controls.find((one) => one.label === label)

      return textFingerprint(field?.value ?? '') === text
    })
  const { steps, controller, hold } = await fakeSession(mac, { bar: false })
  let asks = 0
  let reason: string | undefined

  hold.subscribe((now) => {
    if (!now) return
    asks++
    hold.shown(now.id, now.check)
    setTimeout(() => hold.accept(now.id), 5)
  })
  for (const list of calls) {
    const id = randomUUID()

    steps.start(controller.grant()!, 'turn', id, readWorkSteps(list)!)
    reason = (await steps.wait(id, 20_000))?.steps.at(-1)?.reason
  }

  return { asks, sent: mac.sent.length, reason }
}

test('choosing an option between the fields and the button keeps the form', async () => {
  for (const between of [[[radio]], [[box]], [[radio, box]], [[radio], [box]]])
    assert.deepEqual(
      await run([FIELDS, ...between, [SEND]]),
      { asks: 1, sent: 1, reason: undefined },
      JSON.stringify(between),
    )
  assert.deepEqual(await run([FIELDS, [radio, SEND]]), { asks: 1, sent: 1, reason: undefined })
})

test('a notice sent away in between keeps the form, unless it changed what was typed', async () => {
  const notice = { action: 'click', role: 'AXButton', label: 'Agora não', what: 'other' }

  for (const calls of [
    [FIELDS, [notice], [SEND]],
    [FIELDS, [notice, SEND]],
    [FIELDS, [notice], [FIELDS[1]!, radio], [SEND]],
    [FIELDS, [notice, FIELDS[1]!, radio, SEND]],
  ])
    assert.deepEqual(
      await run(calls),
      { asks: 1, sent: 1, reason: undefined },
      JSON.stringify(calls),
    )
  const wiped = await run([FIELDS, [notice], [SEND]], (now) => {
    now.windows.Safari!.controls.find(({ label }) => label === 'Name')!.value = 'Bia'
  })

  assert.deepEqual([wiped.asks, wiped.sent], [0, 0])
})

test('an option that changes what was typed, or another button in between, sends nothing', async () => {
  const wiped = await run([FIELDS, [radio], [SEND]], (now) => {
    now.windows.Safari!.controls.find(({ label }) => label === 'Name')!.value = 'Bia'
  })

  assert.equal(wiped.sent, 0)
  const other = { action: 'click', role: 'AXButton', label: 'Próximo', what: 'other' }

  assert.equal((await run([FIELDS, [other], [SEND]])).sent, 0)
})
