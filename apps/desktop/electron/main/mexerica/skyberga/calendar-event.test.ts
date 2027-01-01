// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { fakeMac, fakeSession } from './fake-mac.ts'
import { readWorkSteps } from './work-step.ts'

import type { FakeControl } from './fake-mac.ts'

const QUICK = { role: 'AXTextField', label: 'Novo Evento Rápido', automation_id: 'QuickEventCell' }
const EDITOR: FakeControl[] = [
  { role: 'AXTextField', label: 'Dentista', automation_id: 'title-field' },
  { role: 'AXButton', label: 'Adicionar Convidados', automation_id: 'invitees-button' },
]

/** Calendar as on a Mac: the first Return opens the editor, and one in the title saves the event. */
async function run({ stuck = false, invites = false, tabbed = false } = {}, last: object[] = []) {
  const mac = fakeMac()
  const pressed: string[] = []
  let saved = 0
  let editing = false

  mac.windows = {
    Calendar: {
      ...mac.windows.Safari!,
      app: 'Calendar',
      bundle: 'com.apple.iCal',
      site: undefined,
    },
  }
  const calendar = mac.windows.Calendar!

  calendar.controls = [QUICK]
  calendar.key = (now, keys) => {
    pressed.push(keys)
    const window = now.windows.Calendar!

    if (!editing) {
      editing = true
      window.controls = [...EDITOR]
      if (invites) window.controls.push({ role: 'AXButton', label: 'Enviar' })
    } else if (!stuck) {
      editing = false
      saved++
      window.controls = [{ role: 'AXStaticText', label: 'Dentista. Começa em 14 de janeiro' }]
    }
  }
  mac.front = 'Calendar'
  mac.focusOf = () => ({ role: editing && tabbed ? 'AXPopover' : 'AXTextField', label: 'Dentista' })
  const { steps, controller, hold } = await fakeSession(mac, { bar: false })
  let asks = 0

  hold.subscribe((now) => {
    if (!now) return
    asks++
    hold.shown(now.id, now.check)
    setTimeout(() => hold.cancel(now.id), 5)
  })
  const id = randomUUID()
  const list = [
    {
      action: 'type',
      role: 'AXTextField',
      label: QUICK.label,
      text: 'Dentista 14 de janeiro às 15h',
    },
    { action: 'keys', keys: 'return' },
    ...last,
  ]

  steps.start(controller.grant()!, 'turn', id, readWorkSteps(list)!)
  const report = await steps.wait(id, 20_000)

  return { asks, saved, pressed: pressed.length, step: report?.steps[1], unsaved: report?.unsaved }
}

test('an event counts as saved once its editor closed', async () => {
  const { asks, saved, pressed, step, unsaved } = await run()

  assert.deepEqual([asks, saved, pressed, unsaved], [0, 1, 2, undefined])
  assert.deepEqual([step?.status, step?.saved], ['done', true])
})

test('with the editor still open nothing says it is saved', async () => {
  for (const how of [{ stuck: true }, { invites: true }, { tabbed: true }]) {
    const { saved, pressed, step, unsaved } = await run(how)

    assert.deepEqual([saved, unsaved], [0, true], JSON.stringify(how))
    assert.deepEqual([step?.status, step?.saved], ['unconfirmed', undefined])
    // Where it would invite someone, or not save, no second Return goes out.
    assert.equal(pressed, 'stuck' in how ? 2 : 1, JSON.stringify(how))
  }
})
