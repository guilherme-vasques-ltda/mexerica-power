// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A button that books or orders, on a page that takes the payment, is asked about as paying.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { books } from './booking-labels.ts'
import { fakeMac, fakeSession } from './fake-mac.ts'
import { paysNow } from './pay-labels.ts'
import { readWorkSteps } from './work-step.ts'

import type { FakeControl } from './fake-mac.ts'

async function press(label: string, request: string, title?: string, around?: FakeControl[]) {
  const mac = fakeMac()
  const safari = mac.windows.Safari!

  safari.controls = [
    { role: 'AXGroup', label: '' },
    { role: 'AXStaticText', label: 'Total R$ 300,00', inside: 0 },
    { role: 'AXButton', label, inside: 0, press: () => void mac.sent.push(label) },
  ] as FakeControl[]
  if (around) safari.controls = [...around, { ...safari.controls[2]!, inside: undefined }]
  if (title) safari.title = title
  mac.front = 'Safari'
  const { steps, controller, hold, purchase } = await fakeSession(mac, { bar: false })
  const asked: [string, string | null][] = []

  purchase.asked(request)
  hold.subscribe((now) => {
    if (!now) return
    asked.push([now.kind, now.to])
    hold.shown(now.id, now.check)
    hold.accept(now.id)
  })
  const id = randomUUID()
  const list = readWorkSteps([{ action: 'click', role: 'AXButton', label }])!

  steps.start(controller.grant()!, 'turn', id, list)
  const report = await steps.wait(id, 15_000)

  return { asked, sent: mac.sent, reason: report?.steps[0]?.reason }
}

for (const label of ['Book', 'Encomendar', 'Reservar', 'Kostenpflichtig buchen']) {
  test(`${label} on a payment page asks to pay, with the amount`, async () => {
    const { asked, sent } = await press(label, 'compra a passagem', 'Stripe Checkout')

    assert.deepEqual(asked, [['pay', 'Total R$ 300,00 · lab.test']])
    assert.deepEqual(sent, [label])
  })
  test(`${label} on a payment page nobody asked to buy on is left to the person`, async () => {
    const { asked, sent, reason } = await press(
      label,
      'abre o site e preenche o meu nome',
      'Stripe Checkout',
    )

    assert.deepEqual([asked, sent, reason], [[], [], 'locked'])
  })
}

const card = (label: string): FakeControl[] => [
  { role: 'AXStaticText', label: 'Total: R$ 80,00' },
  { role: 'AXTextField', label },
]

test('a page that asks for a card takes the payment, whatever its title and address', async () => {
  const wanted = 'Reserva a Pousada do Lago no nome de Rita Melo e paga.'

  for (const label of ['Reservar', 'Book', 'Encomendar'])
    for (const field of ['Número do cartão', 'Card number']) {
      const { asked, sent } = await press(label, wanted, undefined, card(field))

      assert.deepEqual(asked, [['pay', 'R$ 80,00 · lab.test']], `${label} ${field}`)
      assert.deepEqual(sent, [label])
    }
  const alone = await press('Reservar', 'abre o site', undefined, card('Número do cartão'))

  assert.deepEqual([alone.asked, alone.sent, alone.reason], [[], [], 'locked'])
  // With no card asked for, it books and the page may charge later.
  const { asked } = await press('Reservar', wanted, undefined, card('Número de pessoas'))

  assert.deepEqual(asked, [['send', 'lab.test']])
})

test('a price in the name hides no booking', async () => {
  for (const label of [
    'Encomendar · R$ 50',
    'Encomendar por R$ 50',
    'Book for $120',
    'Order · 50 €',
  ])
    assert.ok(books(label), label)
  for (const label of ['Facebook', 'Book club $5 rules', 'Como encomendar', '注文履歴'])
    assert.ok(!books(label), label)
  const { asked } = await press('Book for $120', 'abre o site')

  assert.deepEqual(asked, [['send', 'lab.test']])
})

test('in German the button that the law asks for says that it pays', () => {
  for (const label of ['Kostenpflichtig buchen', 'Zahlungspflichtig buchen'])
    assert.ok(paysNow(label, false), label)
  assert.ok(!paysNow('Buchen', false))
})
