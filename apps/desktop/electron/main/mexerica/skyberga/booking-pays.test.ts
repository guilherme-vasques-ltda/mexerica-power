// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A button that books or orders, on a page that takes the payment, is asked about as paying.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { books } from './booking-labels.ts'
import { asksCard, axLocks } from './confirm-policy.ts'
import { fakeMac, fakeSession } from './fake-mac.ts'
import { paysNow } from './pay-labels.ts'
import { readWorkSteps } from './work-step.ts'

import type { FakeControl, FakeMac } from './fake-mac.ts'

/** A button whose press is seen on the page. */
const button = (mac: FakeMac, label: string, inside?: number): FakeControl => ({
  role: 'AXButton',
  label,
  inside,
  press() {
    mac.sent.push(label)
    mac.windows.Safari!.controls.push({ role: 'AXStaticText', label: `Got ${label}` })
  },
})

async function press(
  label: string,
  request: string,
  title?: string,
  around?: FakeControl[],
  list: object[] = [{ action: 'click', role: 'AXButton', label }],
) {
  const mac = fakeMac()
  const safari = mac.windows.Safari!

  safari.controls = [
    { role: 'AXGroup', label: '' },
    { role: 'AXStaticText', label: 'Total R$ 300,00', inside: 0 },
    button(mac, label, 0),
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

  steps.start(controller.grant()!, 'turn', id, readWorkSteps(list)!)
  const report = await steps.wait(id, 15_000)

  return { asked, sent: mac.sent, reason: report?.steps.at(-1)?.reason }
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

  for (const [label, field] of [
    ['Reservar', 'Número do cartão'],
    ['Book', 'Card number'],
  ] as const) {
    const { asked, sent } = await press(label, wanted, undefined, card(field))

    assert.deepEqual(asked, [['pay', 'R$ 80,00 · lab.test']], label)
    assert.deepEqual(sent, [label])
  }
  const alone = await press('Reservar', 'abre o site', undefined, card('Número do cartão'))

  assert.deepEqual([alone.asked, alone.sent, alone.reason], [[], [], 'locked'])
  // With no card asked for, it books and the page may charge later.
  const { asked } = await press('Reservar', wanted, undefined, card('Número de pessoas'))

  assert.deepEqual(asked, [['send', 'lab.test']])
})

test('what sends the form of a page that asks for a card asks to pay', async () => {
  const click = (label: string, what: string) => ({
    action: 'click',
    role: 'AXButton',
    label,
    what,
  })
  const typed = ['Nome', 'Cidade'].map((label) => ({
    action: 'type',
    role: 'AXTextField',
    label,
    text: 'Rita',
  }))
  const fields = typed.map(({ role, label }) => ({ role, label }))
  const wanted = 'Compra o ingresso para mim.'

  for (const [label, last] of [
    ['Enviar', click('Enviar', 'form')],
    ['Concluir', click('Concluir', 'form')],
    ['Enviar', { action: 'keys', keys: 'return', ends: 'send', what: 'form' }],
  ] as const) {
    const around = [...card('Número do cartão'), ...fields]
    const run = (request: string, page = around) =>
      press(label, request, undefined, page, [...typed, last])
    const { asked } = await run(wanted)

    assert.deepEqual(asked, [['pay', 'R$ 80,00 · lab.test']], JSON.stringify(last))
    const alone = await run('preenche o meu cadastro')

    assert.deepEqual([alone.asked, alone.sent, alone.reason], [[], [], 'locked'], label)
    const plain = await run(wanted, [...card('Número de pessoas'), ...fields])

    assert.deepEqual(plain.asked, [['send', 'lab.test']], label)
  }
})

test('on a page that asks for a card, what is not its form stays what it is', async () => {
  const page = [
    ...card('Número do cartão'),
    { role: 'AXTextField', label: 'Nome' },
    { role: 'AXTextField', label: 'Cidade' },
    { role: 'AXTextArea', label: 'Mensagem' },
  ]
  const to = 'Loja do Lago'
  const run = (label: string, request: string, list?: object[]) =>
    press(label, request, `${to} - Ingressos`, page, list)
  const click = (label: string, what = 'message') => ({
    action: 'click',
    role: 'AXButton',
    label,
    ends: 'send',
    what,
    to,
  })

  // It names what goes, and the purchase is still to come.
  for (const label of ['Enviar código', 'Opções de envio']) {
    const { asked, sent } = await run(label, 'Compra o ingresso para mim.')

    assert.deepEqual([asked, sent], [[['send', null]], [label]], label)
  }
  const message = { action: 'type', role: 'AXTextArea', label: 'Mensagem', text: 'Oi' }
  const written = await run('Enviar', 'manda oi para a Loja do Lago', [message, click('Enviar')])

  assert.deepEqual([written.asked, written.sent], [[['send', to]], ['Enviar']])
  // An addressee alone makes no message of the form.
  const typed = ['Nome', 'Cidade'].map((label) => ({
    action: 'type',
    role: 'AXTextField',
    label,
    text: 'Rita',
  }))

  for (const last of [
    [click('Concluir')],
    [message, click('Concluir', 'form')],
    [{ action: 'keys', keys: 'return', ends: 'send', to }],
  ]) {
    const alone = await run('Concluir', 'preenche o meu cadastro', [...typed, ...last])

    assert.deepEqual([alone.asked, alone.sent, alone.reason], [[], [], 'locked'])
  }
  const help = { role: 'AXButton', label: 'Ajuda', description: 'Veja como enviar o seu pedido' }
  const nodes = [{ role: 'AXTextField', label: 'Número do cartão' }, help]
  const lock = axLocks(nodes, { appName: 'Safari', windowTitle: to })(help, [])

  assert.deepEqual(lock, { lock: null, clickLock: null })
})

test('the field of a card is known in every language, and is not any card nor any date', async () => {
  const has = (label: string) => asksCard([{ role: 'AXTextField', label }])

  for (const label of [
    'Card information',
    'Nº do cartão',
    'Dados do cartão',
    'Número de tarjeta',
    'Numéro de carte',
    'Kartennummer',
    'Numero della carta',
    'Numer karty',
    'Номер карты',
    'Номер картки',
    'Nomor kartu',
    'カード番号',
    '卡号',
    '카드 번호',
    'หมายเลขบัตร',
    'कार्ड नंबर',
    'কার্ড নম্বর',
    'کارڈ نمبر',
  ])
    assert.equal(has(label), true, label)
  for (const label of [
    'Validade do passaporte',
    'Passport expiry date',
    'Código de segurança',
    'Número do cartão SUS',
    'Loyalty card number',
    'Número de tarjeta sanitaria',
    'Numéro de carte Vitale',
    'หมายเลขบัตรประชาชน',
    'Número de pessoas',
  ])
    assert.equal(has(label), false, label)
  const flight = 'Reserva o voo para mim'
  const { asked, sent } = await press('Reservar', flight, undefined, card('Validade do passaporte'))

  assert.deepEqual([asked, sent], [[['send', 'lab.test']], ['Reservar']])
})

test('a form filled in before, sent or not, does not refuse the payment of another page', async () => {
  const click = (label: string) => ({ action: 'click', role: 'AXButton', label })
  const fields = ['Nome', 'Cidade'].map((label) => ({ role: 'AXTextField', label }))
  const filled = fields.map((field) => ({ ...field, action: 'type', text: 'Rita' }))

  for (const first of [filled, [...filled, { ...click('Reservar'), what: 'form' }]]) {
    const mac = fakeMac()
    const safari = mac.windows.Safari!

    safari.controls = [...fields, button(mac, 'Reservar')]
    mac.front = 'Safari'
    const { steps, controller, hold, purchase } = await fakeSession(mac, { bar: false })
    let asked: unknown[] = []

    hold.subscribe((now) => {
      if (!now) return
      asked.push([now.kind, now.to])
      hold.shown(now.id, now.check)
      hold.accept(now.id)
    })
    const work = async (turn: string, list: object[]) => {
      const id = randomUUID()

      steps.start(controller.grant()!, turn, id, readWorkSteps(list)!)
      await steps.wait(id, 15_000)
    }

    await work('first', first)
    safari.controls = [
      { role: 'AXStaticText', label: 'Total: R$ 80,00' },
      button(mac, 'Comprar agora'),
    ] as FakeControl[]
    mac.sent.length = 0
    asked = []
    purchase.asked('Paga a conta de luz que está nesta página.')
    await work('second', [
      { action: 'open_url', url: 'https://lab.test/conta' },
      click('Comprar agora'),
    ])

    assert.deepEqual([asked, mac.sent], [[['pay', 'R$ 80,00 · lab.test']], ['Comprar agora']])
  }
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
