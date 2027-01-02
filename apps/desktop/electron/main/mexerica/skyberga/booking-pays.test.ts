// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A button that books or orders, on a page that takes the payment, is asked about as paying.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { aimAt } from './aim.ts'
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
  step: object | object[] = { action: 'click', role: 'AXButton', label },
  cut?: true,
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
  if (cut) safari.cut = cut
  mac.front = 'Safari'
  // Only a key goes to what has the cursor.
  if (!Array.isArray(step) && 'keys' in step) mac.focusOf = () => ({ role: 'AXButton', label })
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
  const list = readWorkSteps([step].flat())!

  steps.start(controller.grant()!, 'turn', id, list)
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

test('a form that pays is not sent from a page that was not read to its end', async () => {
  const send = { action: 'click', role: 'AXButton', label: 'Enviar', ends: 'send', what: 'form' }
  const run = (field: string) =>
    press('Enviar', 'compra o livro', undefined, card(field), send, true)
  const pays = await run('Número do cartão')

  assert.deepEqual([pays.asked, pays.sent, pays.reason], [[], [], 'target_changed'])
  // One that does not pay goes on, with its question.
  const plain = await run('Nome')

  assert.deepEqual([plain.asked, plain.sent], [[['send', 'lab.test']], ['Enviar']])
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

test('a button that only finishes or goes on asks to pay on a page that asks for a card', async () => {
  const wanted = 'Compra o ingresso para mim.'
  const around = card('Número do cartão')

  for (const label of ['Concluir', 'Continuar', 'Salvar e continuar', 'Confirm']) {
    const click = { action: 'click', role: 'AXButton', label }

    for (const step of [
      click,
      { ...click, what: 'other' },
      { ...click, what: 'other', to: 'Loja do Lago' },
      { action: 'keys', keys: 'space' },
      { action: 'keys', keys: 'return' },
    ]) {
      const name = `${label} ${JSON.stringify(step)}`
      const run = (request: string, page = around) => press(label, request, undefined, page, step)
      const { asked } = await run(wanted)

      assert.deepEqual([asked.length, asked[0]?.[0]], [1, 'pay'], name)
      assert.match(asked[0]![1]!, /^R\$ 80,00/u, name)
      const alone = await run('preenche o meu cadastro')

      assert.deepEqual([alone.asked, alone.sent, alone.reason], [[], [], 'locked'], name)
      const plain = await run('segue em frente', card('Número de pessoas'))

      assert.deepEqual(plain.asked, [], name)
    }
  }
})

test('a button that does not say what it does asks by its name on a page that asks for a card', async () => {
  const around = card('Número do cartão')
  const run = (step: object, label: string, page = around) =>
    press(label, 'abre o site e segue', undefined, page, step)
  const asks = async (label: string) => {
    const click = { action: 'click', role: 'AXButton', label }

    for (const step of [
      click,
      { ...click, what: 'other' },
      { ...click, what: 'other', to: 'Loja' },
    ])
      assert.deepEqual((await run(step, label)).asked, [['approve', label]], JSON.stringify(step))
    // One question for each press, and none on any other page.
    assert.equal((await run({ action: 'keys', keys: 'space' }, label)).asked.length, 1, label)
    const [form, ...more] = (await run({ ...click, what: 'form' }, label)).asked

    assert.deepEqual(more, [], label)
    assert.ok(form?.[1]?.startsWith(label), `${label}: ${form}`)
    for (const step of [
      { ...click, what: 'other' },
      { action: 'keys', keys: 'space' },
    ]) {
      const { asked, reason } = await run(step, label, card('Nome'))

      assert.deepEqual([asked, reason === 'locked'], [[], false], label)
    }
  }
  const goesOn = async (label: string) => {
    const step = { action: 'click', role: 'AXButton', label, what: 'other' }

    assert.deepEqual((await run(step, label)).asked, [], label)
  }

  // Each has a Mac of its own.
  await Promise.all([
    ...[
      'Assinar',
      'Renovar assinatura',
      'Start free trial',
      'Avançar',
      'Weiter',
      'Salvar',
      'Selecionar plano',
      'Choose this plan',
      'Adicionar item',
      '+ Add item',
      'Adicionar item por R$ 20',
      'Adicionar saldo',
      'Abrir conta',
    ].map(asks),
    ...[
      'Ver detalhes',
      'Voltar',
      'Salvar rascunho',
      'Selecionar data',
      'Escolher arquivo',
      'Ver planos',
      'Editar',
      'Adicionar',
      'Fechar',
      'Buscar',
      'Cancelar',
      'Ajuda',
      'Copiar',
      'Imprimir',
      'Filtrar',
      'Ordenar',
      'Anexar',
      'Expandir',
      'Anterior',
      'Atualizar',
      'Calcular frete',
      'Calculate shipping',
      'Abrir mapa',
      'Karte öffnen',
    ].map(goesOn),
  ])
  for (const label of ['Calcular e concluir', 'Calcular frete e continuar']) {
    const { asked, sent, reason } = await run({ action: 'click', role: 'AXButton', label }, label)

    assert.deepEqual([asked, sent, reason], [[], [], 'locked'], label)
  }
})

test('a link or a picture drawn as a button asks too on a page that asks for a card', async () => {
  for (const role of ['AXLink', 'AXImage', 'AXStaticText'])
    for (const label of ['Concluir', 'Assinar', 'Termos de uso']) {
      const step = { action: 'click', role, label, what: 'other' }
      const run = (request: string, field = 'Número do cartão') =>
        press(label, request, undefined, [...card(field), { role, label }], step)
      const wanted = await run('Compra o ingresso para mim.')
      const alone = await run('abre o site e segue')
      const plain = await run('abre o site e segue', 'Número de pessoas')
      const name = `${role} ${label}`

      assert.deepEqual(plain.asked, [], name)
      if (label === 'Termos de uso') assert.deepEqual([wanted.asked, alone.asked], [[], []], name)
      else if (label === 'Assinar')
        assert.deepEqual(
          [wanted.asked, alone.asked],
          [[['approve', label]], [['approve', label]]],
          name,
        )
      else {
        assert.deepEqual([wanted.asked.length, wanted.asked[0]?.[0]], [1, 'pay'], name)
        assert.deepEqual([alone.asked, alone.reason], [[], 'locked'], name)
      }
    }
})

test('to go on leaves the purchase to the button that pays', async () => {
  for (const first of ['Continuar', 'Avançar']) {
    const mac = fakeMac()
    const safari = mac.windows.Safari!

    safari.controls = [
      ...card('Número do cartão'),
      button(mac, first),
      button(mac, 'Pagar'),
    ] as FakeControl[]
    mac.front = 'Safari'
    const { steps, controller, hold, purchase } = await fakeSession(mac, { bar: false })
    const asked: string[] = []

    purchase.asked('Compra o ingresso para mim.')
    hold.subscribe((now) => {
      if (!now) return
      asked.push(now.kind)
      hold.shown(now.id, now.check)
      hold.accept(now.id)
    })
    for (const label of [first, 'Pagar', 'Pagar']) {
      const id = randomUUID()
      const list = readWorkSteps([{ action: 'click', role: 'AXButton', label, what: 'other' }])!

      steps.start(controller.grant()!, id, id, list)
      await steps.wait(id, 15_000)
    }
    assert.deepEqual(
      [asked, mac.sent],
      [
        [first === 'Avançar' ? 'approve' : 'pay', 'pay'],
        [first, 'Pagar'],
      ],
    )
  }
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

test('a field with no name takes the one the page shows before it', () => {
  const text = (label: string) => ({ role: 'AXStaticText', label })
  const field = { role: 'AXTextField', label: '' }

  for (const nodes of [
    [text('Número do cartão'), field],
    [{ role: 'AXTextField', label: '1234 1234 1234 1234' }],
  ])
    assert.ok(asksCard(nodes))
  for (const nodes of [
    [text('Número do cartão'), { role: 'AXTextField', label: 'Buscar' }, field],
    [text('Cartão de crédito'), text('Nome'), field],
    [text('Número do cartão SUS'), field],
    [text('Cartão de crédito')],
  ])
    assert.ok(!asksCard(nodes))
})

test('a long page with a total, read only in part, asks by the name of what finishes it', () => {
  const nodes = (...labels: string[]) =>
    labels.map((label, index) => ({
      index,
      parent_index: null,
      role: index ? 'AXStaticText' : 'AXButton',
      label,
    })) as unknown as Parameters<typeof aimAt>[0]['nodes']
  const unsaid = (cut: boolean, ...labels: string[]) => {
    const all = nodes(...labels)

    return !!aimAt({ nodes: all, cut } as Parameters<typeof aimAt>[0], all[0])?.unsaid
  }

  assert.ok(unsaid(true, 'Concluir', 'Total: R$ 80,00'))
  assert.ok(unsaid(true, 'Continuar', 'Total', 'R$ 80,00'))
  assert.ok(!unsaid(false, 'Concluir', 'Total: R$ 80,00'))
  assert.ok(!unsaid(true, 'Concluir', 'Camisa R$ 80,00'))
  assert.ok(!unsaid(true, 'Adicionar ao carrinho', 'Total: R$ 80,00'))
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
