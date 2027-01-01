// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Sending, deleting and paying: one short question with the name of the thing, and nothing before
// its yes. Everything else goes on with no question.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { fakeMac, fakeSession } from './fake-mac.ts'
import { clickQuestion } from './click-question.ts'
import { endingOfLabel } from './label-ending.ts'
import { readWorkSteps } from './work-step.ts'

import type { ActionIntent } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type { FakeMac } from './fake-mac.ts'
import type { Hold } from './hold.ts'

const TIMES = 10
const click = (label: string, more = {}, role = 'AXButton') => ({
  action: 'click',
  role,
  label,
  ...more,
})

type Answer = (hold: Awaited<ReturnType<typeof fakeSession>>['hold'], now: Hold) => void
const yes: Answer = (hold, { id }) => hold.accept(id)
const no: Answer = (hold, { id }) => hold.cancel(id)
const change: Answer = (hold) => void hold.answer('não, para a Bia')

const CASES = {
  send: {
    asks: ['send', 'Bia'],
    asked: 'manda oi para a Bia',
    list: [
      { action: 'open_app', app: 'Messenger' },
      { action: 'type', role: 'AXTextField', label: 'Message', text: 'Oi' },
      click('Deliver', { ends: 'send', what: 'message', to: 'Bia' }),
    ],
    happened: (mac: FakeMac) => mac.sent.length,
  },
  delete: {
    asks: ['delete', 'teste.txt'],
    asked: 'apaga o teste.txt',
    list: [
      click('teste.txt', {}, 'AXImage'),
      { action: 'keys', keys: 'cmd+delete', to: 'outro.txt' },
    ],
    happened: (mac: FakeMac) => mac.acted.filter((one) => one.includes('cmd+delete')).length,
  },
  pay: {
    asks: ['pay', 'R$ 50 à Loja'],
    asked: 'compre esse livro pra mim',
    list: [click('Buy now', { ends: 'send', to: 'R$ 50 à Loja' })],
    happened: (mac: FakeMac) => mac.sent.length,
  },
} as const

async function run(
  name: keyof typeof CASES,
  answer: Answer,
  asked: string = CASES[name].asked,
  calls: readonly (readonly object[])[] = [CASES[name].list],
) {
  const { happened } = CASES[name]
  const mac = fakeMac()

  mac.windows.Safari!.controls.push({
    role: 'AXButton',
    label: 'Buy now',
    press: (now) => {
      now.sent.push('paid')
      now.windows.Safari!.controls.push({ role: 'AXStaticText', label: 'Thank you' })
    },
  })
  mac.windows.Finder = {
    ...mac.windows.Notes!,
    pid: 50,
    id: 500,
    app: 'Finder',
    bundle: 'com.apple.finder',
    title: 'Desktop',
    controls: [
      {
        role: 'AXImage',
        label: 'teste.txt',
        press: () => mac.windows.Finder!.controls.push({ role: 'AXStaticText', label: 'Selected' }),
      },
    ],
    key: () => mac.windows.Finder!.controls.push({ role: 'AXStaticText', label: 'Gone' }),
  }
  if (name !== 'send') mac.front = name === 'pay' ? 'Safari' : 'Finder'
  const { steps, controller, hold, purchase } = await fakeSession(mac, { bar: false })
  const questions: Hold[] = []

  purchase.asked(asked)
  hold.subscribe((now) => {
    if (!now) return
    questions.push(now)
    hold.shown(now.id, now.check)
    setTimeout(() => {
      assert.equal(happened(mac), 0, 'nothing happens before the answer')
      answer(hold, now)
    }, 20)
  })
  let report: Awaited<ReturnType<typeof steps.wait>> = null

  for (const list of calls) {
    const id = randomUUID()

    steps.start(controller.grant()!, 'turn', id, readWorkSteps(list)!)
    report = await steps.wait(id, 20_000)
  }

  return { report, questions, happened: happened(mac) }
}

for (const name of ['send', 'delete', 'pay'] as const) {
  test(`${name}: asked once with its name, and done once after the yes`, async () => {
    for (let n = 0; n < TIMES; n++) {
      const { report, questions, happened } = await run(name, yes)

      assert.deepEqual(
        questions.map(({ kind, to }) => [kind, to]),
        [CASES[name].asks],
        JSON.stringify(report),
      )
      assert.equal(report?.status, 'done', JSON.stringify(report))
      assert.equal(happened, 1)
    }
  })
  test(`${name}: a no and a change do nothing`, async () => {
    for (const answer of [no, change]) {
      const { report, questions, happened } = await run(name, answer)

      assert.equal(questions.length, 1)
      assert.equal(report?.status, 'cancelled')
      assert.equal(happened, 0)
    }
  })
}

test('in Finder only what was selected here is named, also by an earlier call', async () => {
  const erase = { action: 'keys', keys: 'cmd+delete', to: 'outro.txt' }
  const pick = click('teste.txt', {}, 'AXImage')

  assert.deepEqual((await run('delete', no, undefined, [[erase]])).questions[0]?.to, null)
  assert.equal(
    (await run('delete', no, undefined, [[pick], [erase]])).questions[0]?.to,
    'teste.txt',
  )
  const moved = [[pick], [{ action: 'keys', keys: 'down' }, erase]]

  assert.equal((await run('delete', no, undefined, moved)).questions[0]?.to, null)
})

test('a payment the person did not name is asked about, and one they refused is not', async () => {
  const other = await run('pay', no, 'abre a página do livro')

  assert.deepEqual(
    other.questions.map(({ kind, to }) => [kind, to]),
    [CASES.pay.asks],
  )
  assert.equal(other.happened, 0)
  const { report, questions, happened } = await run('pay', yes, 'não compre o livro')

  assert.deepEqual(questions, [])
  assert.equal(report?.steps.at(-1)?.reason, 'locked')
  assert.equal(happened, 0)
})

test('a payment goes on after the fields of its page were filled in', async () => {
  const name = { action: 'type', role: 'AXTextField', label: 'Name', text: 'Ana' }
  const [buy] = CASES.pay.list

  for (const calls of [[[name, buy]], [[name], [buy]]]) {
    const { report, questions, happened } = await run('pay', yes, undefined, calls)

    assert.deepEqual(
      questions.map(({ kind, to }) => [kind, to]),
      [CASES.pay.asks],
      JSON.stringify(report),
    )
    assert.equal(happened, 1)
  }
})

test('a click that came alone is asked about by what it presses', () => {
  const asks = (redactedLabel: string, role = 'AXButton', args: object = { button: 'left' }) =>
    clickQuestion({
      action: 'click',
      args,
      target: { semantic: { role, redactedLabel } },
    } as unknown as ActionIntent)?.kind ?? null

  assert.equal(asks('Enviar'), 'send')
  assert.equal(asks('Apagar'), 'delete')
  assert.equal(asks('Mover para o Lixo', 'AXMenuItem'), 'delete')
  assert.equal(
    asks('teste.txt', 'AXImage', { to: { role: 'AXDockItem', redactedLabel: 'Lixo' } }),
    'delete',
  )
  for (const [label, role] of [
    ['Lixo', 'AXDockItem'],
    ['Lixeira', 'AXCell'],
    ['lixeira velha.txt', 'AXImage'],
    ['Salvar'],
    ['Renomear', 'AXMenuItem'],
    ['Mover para Documentos', 'AXMenuItem'],
    ['Não enviar'],
    ['Cancelar envio'],
  ] as const)
    assert.equal(asks(label, role), null, label)
  assert.equal(asks('Enviar', 'AXButton', { button: 'right' }), null)
  assert.equal(endingOfLabel('移到废纸篓', 'AXMenuItem'), 'delete')
})
