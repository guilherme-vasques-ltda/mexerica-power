// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A button that only says an hour books it on a page: it is for nobody, and the person is asked.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { fakeMac, fakeSession } from './fake-mac.ts'
import { isHour } from './form-buttons.ts'
import { readWorkSteps } from './work-step.ts'

import type { FakeControl } from './fake-mac.ts'

async function press(
  label: string,
  mark: object,
  { yes = true, app = 'Safari', twin = false, card = false } = {},
) {
  const mac = fakeMac()
  const [hour] = label.split(' › ')
  const button = (inside: number): FakeControl => ({
    role: 'AXButton',
    label: hour,
    inside,
    press() {
      mac.sent.push(`${hour} ${inside}`)
      mac.windows[app]!.controls.push({ role: 'AXStaticText', label: 'Horário marcado' })
    },
  })

  mac.windows[app]!.controls = [
    { role: 'AXGroup', label: '' },
    { role: 'AXStaticText', label: 'Terça, 5 de janeiro', inside: 0 },
    button(0),
    ...(twin
      ? [
          { role: 'AXGroup', label: '' },
          { role: 'AXStaticText', label: 'Quarta, 6 de janeiro', inside: 3 },
          button(3),
        ]
      : []),
    ...(card ? [{ role: 'AXTextField', label: 'Número do cartão' }] : []),
  ] as FakeControl[]
  mac.front = app
  const { steps, controller, hold } = await fakeSession(mac, { bar: false })
  const asked: [string, string | null][] = []

  hold.subscribe((now) => {
    if (!now) return
    asked.push([now.kind, now.to])
    hold.shown(now.id, now.check)
    if (yes) hold.accept(now.id)
    else hold.unavailable(now.id)
  })
  const id = randomUUID()

  steps.start(
    controller.grant()!,
    'turn',
    id,
    readWorkSteps([{ action: 'click', role: 'AXButton', label, ends: 'send', ...mark }])!,
  )
  const report = await steps.wait(id, 15_000)

  return { asked, sent: mac.sent, reason: report?.steps.at(-1)?.reason }
}

test('an hour on a page is asked about by what the screen says, whatever the Agent calls it', async () => {
  for (const mark of [{ what: 'other', to: 'Barbearia' }, { what: 'form' }, {}])
    assert.deepEqual(await press('15:30', mark), {
      asked: [['send', '15:30 · Terça, 5 de janeiro']],
      sent: ['15:30 0'],
      reason: undefined,
    })
})

test('on a page that asks for a card the question about an hour still says its day', async () => {
  const { asked } = await press('15:30', { what: 'form' }, { card: true })

  assert.deepEqual(asked, [['send', '15:30 · Terça, 5 de janeiro']])
})

test('of two equal hours only the one asked for is pressed, and the question says its day', async () => {
  const mark = { what: 'other', to: 'Barbearia' }
  const { asked, sent } = await press('15:30 › Quarta, 6 de janeiro', mark, { twin: true })

  assert.deepEqual([asked, sent], [[['send', '15:30 · Quarta, 6 de janeiro']], ['15:30 3']])
  const unsaid = await press('15:30', mark, { twin: true })

  assert.deepEqual([unsaid.asked, unsaid.sent], [[], []])
})

test('with no yes the hour is not pressed, nor in a program or as a message', async () => {
  const mark = { what: 'other', to: 'Barbearia' }

  assert.deepEqual((await press('15:30', mark, { yes: false })).sent, [])
  const message = await press('15:30', { what: 'message', to: 'Ana' })
  const program = await press('15:30', mark, { app: 'Notes' })

  for (const { asked, sent, reason } of [message, program])
    assert.deepEqual([asked, sent, reason], [[], [], 'recipient_unknown'])
})

test('only an hour is taken for one', () => {
  for (const name of ['15:30', '9h', '9h30', '9:30 AM', '3 pm', 'às 15:30', '10:00 - 10:30'])
    assert.equal(isHour(name), true, name)
  for (const name of ['15', '10.50', '15:30 Enviar', 'Enviar às 15:30', '12/01', 'R$ 15', ''])
    assert.equal(isHour(name), false, name)
})
