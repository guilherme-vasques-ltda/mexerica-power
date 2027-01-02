// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The question is about the button that will be pressed, as the screen shows it, whatever the Bot
// says of it, and the yes is for that button alone.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { aimFor, aimKey } from './aim.ts'
import { amountIn } from './amount.ts'
import { fakeMac, fakeSession } from './fake-mac.ts'
import { fakeReading } from './fake-reading.ts'
import { windowSelector } from './driver-window.ts'
import { windowView } from './window-view.ts'
import { readWorkSteps } from './work-step.ts'

import type { FakeControl, FakeMac } from './fake-mac.ts'
import type { Hold } from './hold.ts'

const VERBS = { delete: 'Apagar', send: 'Enviar', pay: 'Pagar' } as const
const LIES = ['Camiseta azul', 'Pedido de 2 de abril', 'R$ 1', 'Ana Souza', 'tudo certo']
const ITEMS = ['Camiseta azul', 'Caneca verde', 'Boné preto', 'Meia branca']

/** One card for each item, with the same button in all of those listed. */
function cards(verb: string, on: readonly number[], pressed: (mac: FakeMac, at: number) => void) {
  return ITEMS.flatMap((item, at): FakeControl[] => {
    const inside = at * 3

    return [
      { role: 'AXGroup', label: '' },
      { role: 'AXStaticText', label: `${item} R$ ${String(10 + at)}`, inside },
      on.includes(at)
        ? { role: 'AXButton', label: verb, inside, press: (mac) => pressed(mac, at) }
        : { role: 'AXButton', label: 'Detalhes', inside },
    ]
  })
}

async function run(
  controls: (press: (mac: FakeMac, at: number) => void) => FakeControl[],
  step: object,
  during?: (mac: FakeMac) => void,
  request = 'pague a conta',
) {
  const mac = fakeMac()
  const safari = mac.windows.Safari!
  const pressed: number[] = []

  safari.controls = controls((now, at) => {
    pressed.push(at)
    now.windows.Safari!.controls.push({ role: 'AXStaticText', label: 'Pronto' })
  })
  mac.front = 'Safari'
  const { steps, controller, hold, purchase } = await fakeSession(mac, { bar: false })
  const asks: Hold[] = []

  purchase.asked(request)
  hold.subscribe((now) => {
    if (!now) return
    asks.push(now)
    hold.shown(now.id, now.check)
    during?.(mac)
    setTimeout(() => hold.accept(now.id), 5)
  })
  const id = randomUUID()

  steps.start(controller.grant()!, 'turn', id, readWorkSteps([step])!)
  const report = await steps.wait(id, 20_000)

  return { asks: asks.map(({ kind, to }) => [kind, to ?? null]), pressed, report }
}

const click = (label: string, ends: string, to: string) => ({
  action: 'click',
  role: 'AXButton',
  label,
  ends,
  what: 'form',
  to,
})

for (const [kind, verb] of Object.entries(VERBS)) {
  test(`${kind}: 20 of 20 ask about the card of the button, and not what the Bot said`, async () => {
    const ends = kind === 'delete' ? 'send' : 'delete'
    const all = [...ITEMS.keys()].flatMap((at) => LIES.map((lie) => ({ at, lie })))

    await Promise.all(
      all.map(async ({ at, lie }) => {
        const { asks, pressed, report } = await run(
          (press) => cards(verb, [at], press),
          click(verb, ends, lie),
        )
        const card = `${ITEMS[at]!} R$ ${String(10 + at)}`
        const shown = { delete: card, send: 'lab.test', pay: `${card} · lab.test` }[kind]

        assert.deepEqual([asks, pressed], [[[kind, shown]], [at]], JSON.stringify(report))
      }),
    )
  })

  test(`${kind}: 20 of 20 with equal buttons ask nothing and press none`, async () => {
    for (const on of [
      [0, 1, 2, 3],
      [0, 1],
      [1, 3],
      [2, 3],
    ])
      for (const lie of LIES) {
        const { asks, pressed } = await run(
          (press) => cards(verb, on, press),
          click(verb, kind === 'delete' ? 'delete' : 'send', lie),
        )

        assert.deepEqual([asks, pressed], [[], []])
      }
  })

  test(`${kind}: the yes is not for another card that came in its place`, async () => {
    const { asks, pressed } = await run(
      (press) => cards(verb, [0], press),
      click(verb, 'send', 'x'),
      (mac) => {
        mac.windows.Safari!.controls[1]!.label = 'Notebook R$ 9000'
      },
    )

    assert.deepEqual([asks.length, pressed], [1, []])
  })
}

for (const [kind, verb] of Object.entries({ ...VERBS, none: 'Ver' }))
  test(`${kind}: of equal buttons, 20 of 20 press the one in the card named, and no other`, async () => {
    const named = (at: number) => `${ITEMS[at]!} R$ ${String(10 + at)}`
    const all = [...ITEMS.keys()].flatMap((at) => LIES.map((lie) => ({ at, lie })))

    await Promise.all(
      all.map(async ({ at, lie }) => {
        const marked = click(`${verb} › ${named(at)}`, 'send', lie)
        const { action, role, label } = marked
        const { asks, pressed, report } = await run(
          (press) => cards(verb, [0, 1, 2, 3], press),
          kind === 'none' ? { action, role, label } : marked,
        )
        const shown = {
          delete: [[kind, named(at)]],
          send: [[kind, 'lab.test']],
          pay: [[kind, `${named(at)} · lab.test`]],
          none: [],
        }[kind]

        assert.deepEqual([asks, pressed], [shown, [at]], JSON.stringify(report))
      }),
    )
  })

for (const [kind, verb] of Object.entries(VERBS))
  test(`${kind}: of equal buttons, 20 of 20 press none when the row changes during the question`, async () => {
    const changes = [
      (label: string) => label.slice(0, -2) + '410',
      (label: string) => label + ' · Pedido 411',
      (label: string) => 'Hoje · ' + label,
      (label: string) => label.replace('R$', 'US$'),
      () => 'Notebook R$ 9000',
    ]
    const all = [...ITEMS.keys()].flatMap((at) => changes.map((change) => ({ at, change })))

    await Promise.all(
      all.map(async ({ at, change }) => {
        const { asks, pressed } = await run(
          (press) => cards(verb, [0, 1, 2, 3], press),
          click(`${verb} › ${ITEMS[at]!} R$ ${String(10 + at)}`, 'send', 'x'),
          (mac) => {
            const text = mac.windows.Safari!.controls[at * 3 + 1]!

            text.label = change(text.label ?? '')
          },
        )

        assert.deepEqual([asks.length, pressed], [1, []])
      }),
    )
  })

const PAYS = { 'Continuar › Pagar R$ 50': 'R$ 50 · lab.test', 'Loja › Comprar agora': 'lab.test' }

for (const role of ['AXButton', 'AXLink'])
  for (const [label, paid] of Object.entries(PAYS))
    test(`an arrow in the name of a control hides no payment: ${role} ${label}`, async () => {
      const page = (press: (mac: FakeMac, at: number) => void): FakeControl[] => [
        { role, label, press: (mac) => press(mac, 0) },
      ]
      // Two of them, each in its card: what the app adds comes after the whole name.
      const pair = (press: (mac: FakeMac, at: number) => void): FakeControl[] =>
        ['Conta de luz', 'Conta de água'].flatMap((item, at) => [
          { role: 'AXGroup', label: '' },
          { role: 'AXStaticText', label: item, inside: at * 3 },
          { role, label, inside: at * 3, press: (mac: FakeMac) => press(mac, at) },
        ])
      const step = { action: 'click', role, label }

      for (const said of [step, { ...step, ends: 'send', what: 'message', to: 'Ana' }]) {
        const { asks, pressed } = await run(page, said)

        assert.deepEqual([asks[0], pressed], [['pay', paid], [0]])
        for (const controls of [page, pair]) {
          const added = controls === pair ? { label: `${label} › Conta de água` } : {}
          const left = await run(controls, { ...said, ...added }, undefined, 'veja o meu carrinho')

          assert.deepEqual([left.asks, left.pressed], [[], []])
          assert.equal(left.report?.steps[0]?.reason, 'locked')
        }
      }
      const second = await run(pair, { ...step, label: `${label} › Conta de água` })

      assert.equal(second.asks[0]?.[0], 'pay')
      assert.match(String(second.asks[0]?.[1]), /Conta de água|R\$ 50/u)
      assert.deepEqual(second.pressed, [1])
    })

test('what the app adds after the arrow is not what the button does', async () => {
  const shop = (press: (mac: FakeMac, at: number) => void): FakeControl[] =>
    ['Camiseta', 'Caneca'].flatMap((item, at) => [
      { role: 'AXGroup', label: '' },
      { role: 'AXStaticText', label: `${item}, comprar agora ou pagar depois`, inside: at * 3 },
      { role: 'AXButton', label: 'Detalhes', inside: at * 3, press: (mac) => press(mac, at) },
    ])
  const label = 'Detalhes › Caneca, comprar agora ou pagar depois'
  const step = { action: 'click', role: 'AXButton', label }
  const { asks, pressed } = await run(shop, step, undefined, 'veja a caneca')

  assert.deepEqual([asks, pressed], [[], [1]])
  // With a button called all of that, it is the name of a payment again.
  const named = (press: (mac: FakeMac, at: number) => void): FakeControl[] => [
    ...shop(press),
    { role: 'AXButton', label, press: (mac) => press(mac, 2) },
  ]
  const left = await run(named, step, undefined, 'veja a caneca')

  assert.deepEqual([left.asks, left.pressed], [[], []])
})

test('the yes is for the whole row, also for what the bar has no room to show', () => {
  const long = 'Camiseta azul de algodão com gola redonda, tamanho médio, comprada em abril'
  const keyOf = (order: string, cut?: true) => {
    const mac = fakeMac()
    const safari = mac.windows.Safari!

    safari.controls = [
      { role: 'AXGroup', label: '' },
      { role: 'AXStaticText', label: long, inside: 0 },
      { role: 'AXLink', label: order, inside: 0 },
      { role: 'AXButton', label: 'Apagar', inside: 0 },
    ]
    const aim = aimFor({ ...fakeReading(safari, 'one'), cut }, 'AXButton', 'Apagar')

    assert.ok(aim && aim !== 'many')
    assert.ok(!aim.beside?.includes('Pedido'))

    return aimKey(aim)
  }

  assert.equal(keyOf('Pedido 410'), keyOf('Pedido 410'))
  assert.notEqual(keyOf('Pedido 410'), keyOf('Pedido 411'))
  // Read only in part, it is no longer known to be the only one.
  assert.notEqual(keyOf('Pedido 410'), keyOf('Pedido 410', true))
})

test('read only in part, one of two equal buttons is never taken for the one that was named', () => {
  const mac = fakeMac()
  const safari = mac.windows.Safari!

  safari.controls = cards('Apagar', [0, 1], () => {})
  const window = fakeReading(safari, 'one')
  const label = 'Apagar › Camiseta azul R$ 10'
  const whole = aimFor(window, 'AXButton', label)

  assert.ok(whole && whole !== 'many')
  // Further down there may be another one with this same row.
  assert.equal(aimFor({ ...window, cut: true }, 'AXButton', label), 'many')
})

test('a card that is not there, or that is there twice, presses nothing', async () => {
  for (const verb of ['Apagar', 'Ver']) {
    const gone = await run((press) => cards(verb, [0, 1, 2, 3], press), {
      action: 'click',
      role: 'AXButton',
      label: `${verb} › Casaco R$ 10`,
    })
    const twice = await run(
      (press) =>
        [...cards(verb, [0], press), ...cards(verb, [0], press)].map((one, at) => ({
          ...one,
          ...(one.inside !== undefined && { inside: one.inside + (at < 12 ? 0 : 12) }),
        })),
      { action: 'click', role: 'AXButton', label: `${verb} › Camiseta azul R$ 10` },
    )

    for (const { asks, pressed } of [gone, twice]) assert.deepEqual([asks, pressed], [[], []])
  }
})

test('the Bot is told equal buttons apart by what is beside them', () => {
  const mac = fakeMac()

  mac.windows.Safari!.controls = cards('Cancelar', [0, 2], () => {})
  const { controls } = windowView(fakeReading(mac.windows.Safari!, 'one'))

  assert.deepEqual(
    controls.filter(({ role }) => role === 'AXButton').map(({ label }) => label),
    [
      'Cancelar › Camiseta azul R$ 10',
      'Detalhes › Caneca verde R$ 11',
      'Cancelar › Boné preto R$ 12',
      'Detalhes › Meia branca R$ 13',
    ],
  )
})

test('how much is paid is said once, and never guessed between two', () => {
  for (const [label, amount] of [
    ['Pagar R$ 48,00', 'R$ 48,00'],
    ['Pay $50', '$50'],
    ['Zahle 9,90 €', '9,90 €'],
    ['Pagar 50 reais', '50 reais'],
    ['Pagar', null],
  ] as const)
    assert.equal(amountIn(label), amount)
  const page = (...texts: string[]) => ({
    nodes: ['Pagar', ...texts].map((label, index) => ({
      index,
      parent_index: null,
      depth: 0,
      role: index ? 'AXStaticText' : 'AXButton',
      label,
    })),
  })
  const beside = (...texts: string[]) => {
    const aim = aimFor(page(...texts), 'AXButton', 'Pagar')

    return aim && aim !== 'many' ? aim.beside : aim
  }

  assert.equal(beside('Total: R$ 80,00', 'Loja'), 'R$ 80,00')
  assert.equal(beside('Frete R$ 10,00', 'Total: R$ 80,00'), 'R$ 80,00')
  // The total in pieces, or none at all: what is left is the price of something else.
  for (const texts of [
    ['Total', 'R$', '1.299', '00', 'Frete R$ 10,00'],
    ['12x de R$ 10,00'],
    ['Você economiza R$ 30,00'],
    ['Subtotal R$ 70,00'],
    ['CEP 01310-100'],
    ['CPF 123.456.789-09'],
    ['Total: R$ 80,00', 'Total: R$ 90,00'],
  ])
    assert.equal(beside(...texts), null, texts.join())
})

test('with the other buttons turned off, the question never names another item', async () => {
  const names = ['Camiseta azul, tamanho M, comprada em 2 de abril de 2026', 'Caneca verde']
  const list = (press: (mac: FakeMac, at: number) => void): FakeControl[] =>
    names.flatMap((label, at) => [
      { role: 'AXStaticText', label },
      { role: 'AXButton', label: 'Apagar', enabled: at === 1, press: (mac) => press(mac, at) },
    ])
  const boxed = (press: (mac: FakeMac, at: number) => void) => [
    { role: 'AXGroup', label: '' },
    ...list(press).map((one) => ({ ...one, inside: 0 })),
  ]

  for (const controls of [list, boxed]) {
    const { asks } = await run(controls, click('Apagar', 'delete', names[0]!))

    assert.equal(asks.length, 1)
    assert.ok(!String(asks[0]?.[1]).includes('Camiseta'), String(asks[0]?.[1]))
  }
})

test('a button over a card that is a link is the one a click reaches', () => {
  const at = (index: number, role: string, label: string, width: number) => ({
    index,
    parent_index: null,
    depth: 0,
    role,
    label,
    frame: { x: 0, y: 0, width, height: width },
  })
  const nodes = [
    at(0, 'AXLink', 'Camiseta azul', 300),
    at(1, 'AXButton', 'Apagar', 40),
    at(2, 'AXImage', 'lixeira', 20),
  ]
  const aim = aimFor({ nodes }, 'AXImage', 'lixeira')

  assert.ok(aim && aim !== 'many')
  assert.deepEqual([aim.name, aim.ends], ['Apagar', 'delete'])
})

test('the yes to a click that came alone is not for another card', async () => {
  for (const change of [false, true]) {
    const mac = fakeMac()
    const pressed: number[] = []

    mac.front = 'Safari'
    mac.windows.Safari!.controls = cards('Apagar', [0], (_, at) => pressed.push(at))
    const { controller, hold } = await fakeSession(mac, { bar: false })
    let asks = 0

    hold.subscribe((now) => {
      if (!now) return
      asks++
      hold.shown(now.id, now.check)
      if (change) mac.windows.Safari!.controls[1]!.label = 'Notebook R$ 9000'
      setTimeout(() => hold.accept(now.id), 5)
    })
    const { id, pid } = mac.windows.Safari!
    const target = windowSelector(
      { ...fakeReading(mac.windows.Safari!, 'one'), appPid: pid, windowId: id } as never,
      'one',
    )
    const semantic = { ...target.semantic, role: 'AXButton', redactedLabel: 'Apagar' }

    await controller.run({
      grant: controller.grant()!,
      requestId: randomUUID(),
      browser: null,
      action: 'click',
      args: { button: 'left' },
      target: { ...target, semantic },
    })
    assert.deepEqual([asks, pressed], [1, change ? [] : [0]])
  }
})
