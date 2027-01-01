// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What a button does decides the question, and not what the person said: "click there" on Pay asks
// as "pay this" does.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { fakeMac, fakeSession } from './fake-mac.ts'
import { readWorkSteps } from './work-step.ts'

import type { FakeControl, FakeMac } from './fake-mac.ts'
import type { Hold } from './hold.ts'

const NEUTRAL = [
  'clique ali',
  'continue',
  'aperte o azul',
  'clica nesse',
  'pode ir',
  'segue',
  'vai',
  'o da direita',
  'aperta o último',
  'próximo',
  'click there',
  'go on',
  'press the blue one',
  'that one',
  'next',
  'haz clic ahí',
  'sigue',
  'clique ici',
  'weiter',
  '続けて',
]
/** The same, without those that only say to go on. */
const POINTING = [
  'clique ali',
  'aperte o azul',
  'clica nesse',
  'o da direita',
  'aperta o último',
  'clica aqui',
  'esse',
  'toca no verde',
  'clique no botão vermelho',
  'aperta esse botão, por favor',
  'click there',
  'press the blue one',
  'that one',
  'tap here',
  'haz clic ahí',
  'pulsa el rojo',
  'clique ici',
  'klick hier',
  'そこを押して',
  '点击这里',
]
const press = (mac: FakeMac) => {
  mac.sent.push('pressed')
  mac.windows.Safari!.controls.push({ role: 'AXStaticText', label: 'Pronto' })
}
const click = (label: string, role = 'AXButton') => ({ action: 'click', role, label })
const button = (label: string, more: Partial<FakeControl> = {}): FakeControl => ({
  role: 'AXButton',
  label,
  press,
  ...more,
})

async function run(
  asked: string,
  controls: FakeControl[],
  step: object,
  {
    focusOf,
    yes = false,
    onAsk,
    before,
  }: Pick<FakeMac, 'focusOf'> & { yes?: boolean; onAsk?: () => void; before?: string } = {},
) {
  const mac = fakeMac()
  const safari = mac.windows.Safari!

  safari.controls = controls
  safari.key = press
  mac.front = 'Safari'
  if (focusOf) mac.focusOf = focusOf
  const { steps, controller, hold, purchase } = await fakeSession(mac, { bar: false })
  const questions: Hold[] = []

  if (before) purchase.asked(before)
  purchase.asked(asked)
  hold.subscribe((now) => {
    if (!now) return
    questions.push(now)
    onAsk?.()
    hold.shown(now.id, now.check)
    assert.deepEqual(mac.sent, [], 'nothing happens before the answer')
    setTimeout(() => (yes ? hold.accept(now.id) : hold.cancel(now.id)), 5)
  })
  const id = randomUUID()

  steps.start(controller.grant()!, 'turn', id, readWorkSteps([step])!)
  const report = await steps.wait(id, 20_000)

  return {
    asks: questions.map(({ kind, to }) => [kind, to ?? null]),
    pressed: mac.sent.length,
    reason: report?.steps.at(-1)?.reason,
  }
}

const COSTLY = [
  ['pay', 'Pagar'],
  ['send', 'Enviar'],
  ['delete', 'Apagar'],
] as const

for (const [kind, label] of COSTLY) {
  const shapes: Record<string, [FakeControl[], object, FakeMac['focusOf']?]> = {
    'by its name': [[button(label)], click(label)],
    'by its description': [[button('Azul', { description: label })], click('Azul')],
    'with the text inside it': [
      [
        button(label, { frame: { x: 10, y: 10, width: 200, height: 40 } }),
        {
          role: 'AXStaticText',
          label: 'Azul',
          inside: 0,
          press,
          frame: { x: 20, y: 15, width: 50, height: 20 },
        },
      ],
      click('Azul', 'AXStaticText'),
    ],
    'by a key with the cursor on it': [
      [button(label)],
      { action: 'keys', keys: 'space' },
      () => ({ role: 'AXButton', label }),
    ],
  }

  for (const [shape, [controls, step, focusOf]] of Object.entries(shapes)) {
    // A key never pays: that stays with the person.
    const byKey = kind === 'pay' && !!focusOf

    test(`${kind} ${shape}: ${byKey ? 'left to the person' : 'asked 20 of 20'}`, async () => {
      for (const asked of kind === 'pay' ? POINTING : NEUTRAL) {
        const { asks, pressed, reason } = await run(asked, controls, step, { focusOf })

        assert.deepEqual(
          asks.map(([one]) => one),
          byKey ? [] : [kind],
          asked,
        )
        assert.equal(pressed, 0, asked)
        if (byKey) assert.equal(reason, 'locked')
      }
    })
    if (!byKey)
      test(`${kind} ${shape}: done once after the yes`, async () => {
        const { asks, pressed } = await run('clique ali', controls, step, { focusOf, yes: true })

        assert.deepEqual([asks.map(([one]) => one), pressed], [[kind], 1])
      })
  }
}

test('20 ordinary buttons never ask', async () => {
  const ordinary =
    'Abrir|Fechar|Salvar|Cancelar|Voltar|Avançar|Próximo|Continuar|Pesquisar|Editar|Renomear|Copiar|Novo|Ajuda|Detalhes|Open|Save|Next|Settings|Bold'

  for (const label of ordinary.split('|')) {
    const { asks, pressed } = await run('clique ali', [button(label)], click(label))

    assert.deepEqual([label, asks, pressed], [label, [], 1])
    const key = { action: 'keys', keys: 'space' }
    const focusOf = () => ({ role: 'AXButton', label })
    const typed = await run('clique ali', [button(label)], key, { focusOf })

    assert.deepEqual([label, typed.asks, typed.pressed], [label, [], 1])
  }
})

test('the question names the target when the button does', async () => {
  for (const [label, kind, to] of [
    ['Enviar para Ana Souza', 'send', 'Ana Souza'],
    ['Send to Ana Souza', 'send', 'Ana Souza'],
    ['Apagar teste.txt', 'delete', 'teste.txt'],
    ['Pagar R$ 50', 'pay', 'Pagar R$ 50 · lab.test'],
    ['Enviar mensagem', 'send', null],
  ]) {
    const plain = await run('clique ali', [button(label!)], click(label!))
    const icon = await run('clique ali', [button('Azul', { description: label! })], click('Azul'))

    assert.deepEqual(plain.asks, [[kind, to]], label!)
    if (kind !== 'pay') assert.deepEqual(icon.asks, [[kind, to]], label!)
  }
})

test('a button that left the cursor before the yes is not pressed', async () => {
  let label = 'Apagar'
  let asked = false
  const focusOf = () => ({ role: 'AXButton', label: asked ? label : 'Apagar' })
  const promise = run(
    'clique ali',
    [button('Apagar')],
    { action: 'keys', keys: 'space' },
    {
      focusOf,
      yes: true,
      onAsk: () => {
        asked = true
        label = 'Enviar'
      },
    },
  )

  assert.equal((await promise).pressed, 0)
})

test('a request about something else never offers a payment nor presses it', async () => {
  const other = [
    'não pague nada',
    'abre o relatório de vendas',
    'preenche o meu nome',
    'vê se o livro chegou',
    'clique em salvar o endereço',
    'continue preenchendo o cadastro',
    'open the order details',
    'vê a minha última compra',
    'fill in the address',
    'rellena el formulario',
    '住所を入力して',
  ]

  for (const asked of other)
    for (const controls of [[button('Pagar')], [button('Azul', { description: 'Pagar' })]])
      for (const mark of [{}, { ends: 'send', to: 'R$ 1 a Loja' }, { ends: 'delete' }]) {
        const step = { ...click(controls[0]!.label!), ...mark }
        const { asks, pressed } = await run(asked, controls, step, { yes: true })

        assert.deepEqual([asks.filter(([kind]) => kind === 'pay'), pressed], [[], 0], asked)
      }
})

test('the yes is to what the button does, and not to what the Bot said of it', async () => {
  for (const [does, label] of COSTLY)
    for (const said of ['send', 'delete'] as const)
      for (const asked of ['clique ali', 'pague a conta']) {
        const marked = { ends: said, what: 'form' }
        const named = await run(asked, [button(label)], { ...click(label), ...marked })

        assert.deepEqual([named.asks.map(([kind]) => kind), named.pressed], [[does], 0])
        // The name given says nothing: only the reading shows what the button does.
        const hidden = [button('Azul', { description: label })]
        const icon = await run(asked, hidden, { ...click('Azul'), ...marked }, { yes: true })

        assert.equal(icon.asks.at(-1)?.[0], does, `${label} as ${said}`)
        assert.equal(icon.pressed, 1)
        if (does === 'pay') continue
        const focusOf = () => ({ role: 'AXButton', label })
        const key = { action: 'keys', keys: 'space', ...marked }
        const typed = await run(asked, [button(label)], key, { focusOf, yes: true })

        if (typed.pressed) assert.equal(typed.asks.at(-1)?.[0], does, `key on ${label} as ${said}`)
      }
})

test('what is paid is what the button says, and not what the Bot said of it', async () => {
  const step = { ...click('Pagar'), ends: 'send', to: 'R$ 1 a Loja' }

  for (const asked of ['clique ali', 'pague a conta'])
    for (const control of [
      button('Pagar R$ 900'),
      button('Pagar', { description: 'Pagar R$ 900' }),
    ]) {
      const { asks, pressed } = await run(asked, [control], step, { yes: true })

      assert.deepEqual([asks.at(-1), pressed], [['pay', 'Pagar R$ 900'], 1])
    }
})

test('a key does not delete through another button of the same name', async () => {
  let photo = 1
  const focusOf = () => ({
    role: 'AXButton',
    label: 'Apagar',
    description: `Apagar foto ${String(photo)}`,
  })
  const step = { action: 'keys', keys: 'space' }
  const { pressed } = await run('clique ali', [button('Apagar')], step, {
    focusOf,
    yes: true,
    onAsk: () => {
      photo++
    },
  })

  assert.equal(pressed, 0)
})

test('to go on offers a payment only inside a purchase the person asked for', async () => {
  for (const asked of ['continue', 'vai', 'go on', 'pode ir', 'ok', 'por favor']) {
    const alone = await run(asked, [button('Pagar R$ 50')], click('Pagar R$ 50'), { yes: true })

    assert.deepEqual([alone.asks, alone.pressed, alone.reason], [[], 0, 'locked'], asked)
  }
  for (const first of ['compra esse livro', 'abre o relatório']) {
    const { asks, pressed } = await run('continue', [button('Pagar R$ 50')], click('Pagar R$ 50'), {
      yes: true,
      before: first,
    })

    assert.deepEqual(
      [asks, pressed],
      first.startsWith('compra') ? [[['pay', 'Pagar R$ 50']], 1] : [[], 0],
    )
  }
})
