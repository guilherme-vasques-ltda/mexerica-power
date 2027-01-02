import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { fakeMac, fakeSession } from './fake-mac.ts'
import { readWorkSteps } from './work-step.ts'
import type { FakeControl } from './fake-mac.ts'

const question = 'Posso parcelar a compra?'
const role = 'AXDisclosureTriangle'
const summary = { action: 'click', role, label: question }

async function help(label = question, kind = role) {
  const mac = fakeMac()

  mac.front = 'Safari'
  const page = mac.windows.Safari!

  page.title = 'Ajuda'
  page.tab = '1/2:3:4'
  page.controls = [
    { role: 'AXWebArea' },
    { role: 'AXGroup', subrole: 'AXDetails', inside: 0 },
    {
      role: kind,
      subrole: 'AXSummary',
      label,
      title: label,
      inside: 1,
      press: () => mac.sent.push('pressed'),
      expand: () =>
        page.controls.push({ role: 'AXStaticText', label: 'Em até seis vezes.', inside: 1 }),
    },
  ]
  const { steps, controller, purchase, hold } = await fakeSession(mac, { bar: false })
  const asked: string[] = []

  purchase.asked(`Pela ajuda: ${label}`)
  hold.subscribe((now) => {
    if (!now) return
    asked.push(now.kind)
    hold.shown(now.id, now.check)
    hold.cancel(now.id)
  })
  const run = async (actions: object[], saved = false) => {
    const id = randomUUID()
    const list = readWorkSteps(actions)!

    steps.start(
      controller.grant()!,
      'turn',
      id,
      list,
      Infinity,
      undefined,
      saved ? list : undefined,
    )

    return (await steps.wait(id, 5_000))!
  }
  const click = (more = {}) => run([{ action: 'click', role: kind, label, ...more }])

  return { mac, page, asked, run, click, purchase }
}

test('opens the answer, never the summary or a button inside it', async () => {
  for (const [label, mark] of [
    [question, {}],
    ['Where is my purchase?', { what: 'other' }],
  ] as const) {
    const { mac, page, asked, click } = await help(label)

    page.controls.push({
      role: 'AXButton',
      label: 'Comprar',
      inside: 2,
      press: () => mac.sent.push('buy'),
    })
    const report = await click(mark)

    assert.deepEqual([asked, mac.sent, mac.acted], [[], [], [`Safari:expand:${label}`]])
    assert.equal(page.controls.at(-1)?.label, 'Em até seis vezes.')
    assert.deepEqual(mac.heldFor, [label])
    assert.equal(report.steps[0]?.status, 'done')
    assert.equal(
      report.marks.some((mark) => mark?.ends),
      false,
    )
  }
})

test('a missing expansion is never inferred from some other change on the page', async () => {
  const { mac, page, click } = await help()

  mac.silent = 1
  page.controls[2]!.expand = () => {
    page.controls.push({ role: 'AXStaticText', label: 'Outra notícia' })
  }
  const report = await click()

  assert.equal(report.steps[0]?.status, 'unconfirmed')
  assert.deepEqual(mac.acted, [`Safari:expand:${question}`])
})

test('a compact Safari reading leaves the parent check to the native expansion, never a press', async () => {
  const { mac, page, asked, click } = await help()

  page.controls.splice(1, 1)
  page.controls[1]!.inside = 0
  const report = await click({ what: 'other' })

  assert.equal(report.steps[0]?.status, 'done')
  assert.deepEqual([asked, mac.sent, mac.acted], [[], [], [`Safari:expand:${question}`]])
})

test('an ordinary control, a different parent, a cut or a duplicate never expands', async () => {
  for (const role of ['AXButton', 'AXLink']) {
    const { mac, click } = await help(question, role)

    await click()
    assert.deepEqual(mac.acted, [])
  }
  for (const change of [
    (page) => {
      page.controls[1]!.subrole = 'AXApplicationGroup'
    },
    (page) => {
      page.controls[2]!.subrole = 'AXToggle'
    },
    (page) => {
      page.cut = true
    },
    (page) => {
      page.controls.push({ ...page.controls[2]! })
    },
    (page) => {
      page.controls.push({ role: 'AXTextField', label: 'Número do cartão', inside: 0 })
    },
    (page) => {
      page.title = 'Stripe Checkout'
    },
    (page) => {
      page.tab = undefined
    },
  ] as ((page: Awaited<ReturnType<typeof help>>['page']) => void)[]) {
    const { page, mac, click } = await help()

    change(page)
    await click()
    assert.deepEqual(mac.acted, [])
  }
})

test('an explicit send, a deletion, a payment and a saved step never use expansion', async () => {
  for (const ends of ['send', 'delete']) {
    const { mac, click } = await help()

    await click({ ends })
    assert.deepEqual(mac.acted, [])
  }
  const saved = await help()

  await saved.run([summary], true)
  assert.deepEqual(saved.mac.acted, [])
  const pay = await help('Pagar agora')

  await pay.click()
  assert.deepEqual(pay.mac.acted, [])
  for (const mark of [{}, { what: 'other' }, { what: 'form', ends: 'send' }]) {
    const { mac, click, purchase, asked } = await help('Pagar R$ 20', 'AXButton')

    purchase.asked('Pague o pedido de R$ 20')
    await click(mark)
    assert.deepEqual([asked, mac.acted], [['pay'], []])
  }
})

test('a different name or address between reading and acting stops expansion', async () => {
  for (const address of [false, true]) {
    const { mac, page, click, run } = await help()

    await run([])
    if (address) page.tab = '1/2:3:5'
    else page.controls[2]!.label = 'Onde está minha compra?'
    await click()
    assert.deepEqual(mac.acted, [])
  }
})

test('opening details does not send or vouch for the text typed before it', async () => {
  const { mac, page, run } = await help()
  const send: FakeControl = {
    role: 'AXButton',
    label: 'Enviar',
    inside: 0,
    press: () => mac.sent.push('message'),
  }

  page.controls.push({ role: 'AXTextField', label: 'Mensagem', inside: 0 }, send)
  await run([
    { action: 'type', role: 'AXTextField', label: 'Mensagem', text: 'Olá' },
    summary,
    { action: 'click', role: send.role, label: send.label, what: 'form', ends: 'send' },
  ])
  assert.ok(mac.acted.some((action) => action.includes(':type_text:')))
  assert.deepEqual(mac.sent, [])
})
