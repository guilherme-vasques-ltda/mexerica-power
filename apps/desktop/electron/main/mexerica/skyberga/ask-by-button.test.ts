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
const press = (mac: FakeMac) => void mac.sent.push('pressed')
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
  }: Pick<FakeMac, 'focusOf'> & { yes?: boolean; onAsk?: () => void } = {},
) {
  const mac = fakeMac()
  const safari = mac.windows.Safari!

  safari.controls = controls
  safari.key = press
  mac.front = 'Safari'
  if (focusOf) mac.focusOf = focusOf
  const { steps, controller, hold, purchase } = await fakeSession(mac, { bar: false })
  const questions: Hold[] = []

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
      for (const asked of NEUTRAL) {
        const { asks, pressed, reason } = await run(asked, controls, step, { focusOf })

        assert.deepEqual(asks, byKey ? [] : [[kind, null]], asked)
        assert.equal(pressed, 0, asked)
        if (byKey) assert.equal(reason, 'locked')
      }
    })
    if (!byKey)
      test(`${kind} ${shape}: done once after the yes`, async () => {
        const { asks, pressed } = await run('clique ali', controls, step, { focusOf, yes: true })

        assert.deepEqual([asks, pressed], [[[kind, null]], 1])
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
    ['Pagar R$ 50', 'pay', 'Pagar R$ 50'],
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

test('a request not to pay leaves the payment to the person', async () => {
  const { asks, pressed, reason } = await run('não pague nada', [button('Pagar')], click('Pagar'))

  assert.deepEqual([asks, pressed, reason], [[], 0, 'locked'])
})
