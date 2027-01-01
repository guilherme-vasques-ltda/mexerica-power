// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The question is about the button that will be pressed, as the screen shows it, whatever the Bot
// says of it, and the yes is for that button alone.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { aimFor } from './aim.ts'
import { amountIn } from './amount.ts'
import { fakeMac, fakeSession } from './fake-mac.ts'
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

  purchase.asked('pague a conta')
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
  assert.equal(beside('Frete R$ 10,00', 'Total R$ 80,00'), null)
})
