// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { eventIn } from './calendar-event.ts'
import { focusFacts } from './confirm-policy.ts'
import { fakeMac, fakeSession } from './fake-mac.ts'
import { readWorkSteps } from './work-step.ts'

import type { AxFacts } from './confirm-policy.ts'
import type { FakeControl } from './fake-mac.ts'

const QUICK = { role: 'AXTextField', label: 'Novo Evento Rápido', automation_id: 'QuickEventCell' }
const ids = (...parts: [string, string, string?][]): FakeControl[] => [
  { role: 'AXPopover', label: '' },
  ...parts.map(([role, label, id]) => ({
    role,
    label,
    inside: 0,
    ...(id && { automation_id: id }),
  })),
]
const TITLE = ['AXTextField', 'Dentista', 'title-field'] as [string, string, string]
const PLACE = ['AXTextField', 'Localização', 'location-field'] as [string, string, string]
const CHOICES = [
  ['AXRadioButton', 'Evento'],
  ['AXRadioButton', 'Lembrete'],
] as [string, string][]
// As Calendar shows them on a Mac. The button of the guests goes away once their field is open.
const PLAIN = ids(TITLE, PLACE, ['AXButton', 'Adicionar Convidados', 'invitees-button'], ...CHOICES)
const GUEST_FIELD = ids(TITLE, PLACE, ['AXTextField', 'Adicione Convidados'], ...CHOICES)
const withGuest = (button: string) =>
  ids(
    TITLE,
    PLACE,
    ['AXTextField', 'bia@aurora.test'],
    ['AXTextField', 'Adicione Convidados'],
    ['AXButton', button],
    ...CHOICES,
  )
const title: AxFacts = { role: 'AXTextField', label: 'Dentista', eventTitle: true }

type How = {
  editor?: FakeControl[]
  focus?: AxFacts
  stuck?: boolean
  open?: boolean
  lost?: boolean
}

/** Calendar as on a Mac: the first Return opens the editor, and one in the title saves the event. */
async function run({
  editor = PLAIN,
  focus = title,
  stuck = false,
  open = false,
  lost = false,
}: How = {}) {
  const mac = fakeMac()
  let pressed = 0
  let saved = 0
  let editing = open

  mac.windows = {
    Calendar: {
      ...mac.windows.Safari!,
      app: 'Calendar',
      bundle: 'com.apple.iCal',
      site: undefined,
    },
  }
  const calendar = mac.windows.Calendar!

  calendar.controls = open ? [...editor] : [QUICK]
  calendar.key = (now) => {
    const window = now.windows.Calendar!

    pressed++
    if (lost) window.controls = [{ role: 'AXStaticText', label: 'Janeiro' }]
    else if (!editing) {
      editing = true
      window.controls = [...editor]
    } else if (!stuck) {
      editing = false
      saved++
      window.controls = [{ role: 'AXStaticText', label: 'Dentista. Começa em 14 de janeiro' }]
    }
  }
  mac.front = 'Calendar'
  mac.focusOf = () => (editing ? focus : { role: 'AXTextField', label: QUICK.label })
  const { steps, controller, hold } = await fakeSession(mac, { bar: false })
  let asks = 0

  hold.subscribe((now) => {
    if (!now) return
    asks++
    hold.shown(now.id, now.check)
    setTimeout(() => hold.cancel(now.id), 5)
  })
  const id = randomUUID()
  const text = 'Dentista 14 de janeiro às 15h'
  const list = [
    ...(open ? [] : [{ action: 'type', role: 'AXTextField', label: QUICK.label, text }]),
    { action: 'keys', keys: 'return' },
  ]

  steps.start(controller.grant()!, 'turn', id, readWorkSteps(list)!)
  const report = await steps.wait(id, 20_000)
  const { status, saved: told } = report?.steps.at(-1) ?? {}

  return { asks, saved, pressed, status, told, unsaved: report?.unsaved }
}

test('an event counts as saved once its editor closed', async () => {
  assert.deepEqual(await run(), {
    asks: 0,
    saved: 1,
    pressed: 2,
    status: 'done',
    told: true,
    unsaved: undefined,
  })
})

const left = { asks: 0, saved: 0, status: 'unconfirmed', told: undefined, unsaved: true }

test('with the editor still open nothing says it is saved', async () => {
  assert.deepEqual(await run({ stuck: true }), { ...left, pressed: 2 })
})

test('when the field closes and no editor opens, nothing says the event was added', async () => {
  assert.deepEqual(await run({ lost: true }), { ...left, pressed: 1 })
})

test('the Return that saves goes out only in the title, and in an event with no guest', async () => {
  for (const focus of [
    { role: 'AXTextField', label: 'Localização' },
    { role: 'AXTextField', label: 'Adicione Convidados' },
    { role: 'AXPopover' },
  ])
    assert.deepEqual(await run({ focus }), { ...left, pressed: 1 }, focus.role + focus.label)
  // Whatever the button is called, and with none.
  for (const editor of [
    GUEST_FIELD,
    ...['Enviar', 'Atualizar', 'Update', 'Обновить', 'X'].map(withGuest),
    withGuest('X').filter(({ role }) => role !== 'AXButton'),
    [...PLAIN, { role: 'AXStaticText', label: 'bia@aurora.test', inside: 3 }],
  ])
    assert.deepEqual(await run({ editor }), { ...left, pressed: 1 }, JSON.stringify(editor))
})

test('an editor read only in part, or with no button for guests, is never one with no guest', () => {
  const shown = (controls: FakeControl[], cut?: true) =>
    eventIn({
      bundleId: 'com.apple.iCal',
      cut,
      nodes: controls.map(({ inside, ...node }, index) => ({
        ...node,
        index,
        parent_index: inside ?? null,
      })),
    } as unknown as Parameters<typeof eventIn>[0])
  const guests = PLAIN.filter((one) => one.automation_id === 'invitees-button')

  assert.equal(shown(PLAIN), 'plain')
  assert.equal(shown(PLAIN, true), 'editor')
  assert.equal(shown(PLAIN.filter((one) => !guests.includes(one))), 'editor')
  assert.equal(shown([...PLAIN, ...guests]), 'editor')
})

test('in an event that was open already no Return goes out without a yes', async () => {
  for (const focus of [title, { role: 'AXTextField', label: 'Adicionar Convidados' }]) {
    const { pressed, told, unsaved } = await run({ open: true, focus })

    assert.deepEqual([pressed, told, unsaved], [0, undefined, true], focus.label)
  }
})

test('the guard says only of a field that it is the title of an event', () => {
  const said = { focus: 'control', role: 'AXTextField', eventTitle: true }

  assert.deepEqual(focusFacts(said), { role: 'AXTextField', eventTitle: true })
  assert.equal(focusFacts({ ...said, eventTitle: 'yes' }), null)
  assert.equal(focusFacts({ ...said, role: 'AXButton' }), null)
})
