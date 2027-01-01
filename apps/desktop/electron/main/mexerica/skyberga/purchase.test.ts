// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import { aimKey } from './aim.ts'
import { fakeMac, fakeSession } from './fake-mac.ts'
import { createPurchase } from './purchase.ts'
import { readWorkSteps } from './work-step.ts'

import type { Aim } from './aim.ts'

const buy = { action: 'click', role: 'AXButton', label: 'Buy now', ends: 'send', to: '$50 to Lab' }

async function shop() {
  const mac = fakeMac()

  mac.windows.Safari!.controls.push({
    role: 'AXButton',
    label: 'Buy now',
    press: (now) => {
      now.sent.push('paid')
      now.windows.Safari!.controls.push({ role: 'AXStaticText', label: 'Thank you' })
    },
  })
  mac.front = 'Safari'
  const session = await fakeSession(mac, { bar: false })
  let asked = 0

  session.hold.subscribe((now) => {
    if (!now) return
    asked++
    session.hold.shown(now.id, now.check)
    setTimeout(() => session.hold.accept(now.id), 20)
  })
  session.purchase.asked('buy this book for me')

  return {
    mac,
    asked: () => asked,
    async run(...steps: object[]) {
      const id = randomUUID()

      session.steps.start(session.controller.grant()!, 'turn', id, readWorkSteps(steps)!)

      return (await session.steps.wait(id, 30_000))!
    },
  }
}

test('a purchase whose press never went out is tried again with the same yes', async () => {
  const r = await shop()

  r.mac.unready = 1
  const report = await r.run(buy)

  assert.deepEqual([report.status, r.mac.sent, r.asked()], ['done', ['paid'], 1])
})

test('a purchase that went out is never given back by a later step that did not', async () => {
  const session = 'one'
  const purchase = createPurchase(
    () => session,
    () => ({ wait: async () => ({ grant: {} as never }), takeChange: () => null }) as never,
  )
  const press = (agreed?: 'pay') =>
    purchase.atLock(
      'payment',
      {
        action: 'click',
        grant: { sessionId: session },
        target: { semantic: { redactedLabel: 'Buy now' } },
      } as never,
      new AbortController().signal,
      agreed && { kind: agreed, aim: null },
    )

  // By itself, with the question of its own.
  purchase.asked('buy this')
  assert.equal(await press(), 'go')
  purchase.settled(false)
  assert.equal(purchase.mayPay(), false)
  // In a list that ended without an answer.
  purchase.asked('buy this')
  assert.equal(await press('pay'), 'go')
  purchase.settled(true)
  purchase.settled(false)
  assert.equal(purchase.mayPay(), false)
  // And one that surely never left.
  purchase.asked('buy this')
  assert.equal(await press('pay'), 'go')
  purchase.settled(false)
  assert.equal(purchase.mayPay(), true)
})

test('one request pays once, also when nobody saw the page answer', async () => {
  for (const silent of [0, 1]) {
    const r = await shop()

    if (silent) r.mac.windows.Safari!.controls.at(-1)!.press = (now) => void now.sent.push('paid')
    await r.run(buy)
    await r.run({ ...buy, to: '$50 to Lab again' })
    await r.run({ action: 'type', role: 'AXTextField', label: 'Name', text: 'Ana' })
    await r.run(buy)
    assert.deepEqual([r.mac.sent, r.asked()], [['paid'], 1])
  }
})

test('what the app does by itself finds no purchase asked for before, nor one given back', async () => {
  const session = 'one'
  let changing: 'pay' | null = null
  const purchase = createPurchase(
    () => session,
    () => ({ wait: async () => null, takeChange: () => changing }) as never,
  )

  purchase.asked('buy this')
  changing = 'pay'
  purchase.forget()
  assert.equal(purchase.mayPay(), false)
  changing = null
  purchase.asked('buy this')
  const intent = {
    action: 'click',
    grant: { sessionId: session },
    target: { semantic: { redactedLabel: 'Buy now' } },
  }

  assert.equal(
    await purchase.atLock('payment', intent as never, new AbortController().signal, {
      kind: 'pay',
      aim: null,
    }),
    'go',
  )
  purchase.forget()
  purchase.settled(false)
  assert.equal(purchase.mayPay(), false)
})

test('a yes to pay does not hold when the page was not read to its end', async () => {
  const purchase = createPurchase(
    () => 'one',
    () => ({ wait: async () => null, takeChange: () => null }) as never,
  )
  const aim = { role: 'AXButton', name: 'Buy now', beside: null, row: null, ends: 'send' as const }
  const press = (seen: Aim) => {
    purchase.asked('buy this')

    return purchase.atLock(
      'payment',
      {
        action: 'click',
        grant: { sessionId: 'one' },
        target: { semantic: { redactedLabel: 'Buy now' } },
      } as never,
      new AbortController().signal,
      { kind: 'pay', aim: aimKey(seen) },
      seen,
    )
  }

  assert.equal(await press(aim), 'go')
  assert.equal(await press({ ...aim, cut: true }), 'changed')
})

test('only a request to give, withdraw, sell or bid fills in the form of a payment', async () => {
  const fills = async (text: string) => {
    const purchase = createPurchase(
      () => 'one',
      () => ({ takeChange: () => null }) as never,
    )

    purchase.asked(text)

    const how = await purchase.atLock(
      'payment',
      { action: 'type_text', grant: { sessionId: 'one' } } as never,
      new AbortController().signal,
    )

    return how === 'go'
  }
  const asked =
    'donate 10 to the shelter|quero doar 20 reais|saca 50|sell my shares|dá um lance de 30|assina o plano anual|recarrega o celular|spende 10 Euro|пополни счёт|寄付して|充值 50|open the shop and order milk|abre a loja e faz a compra do livro'
  const other =
    'recarrega a página|assina o documento|assina a newsletter|open the investor report|liga para a dona Ana|investigate this error|open the page|abre o relatório|open the order details|vê a minha compra'

  for (const text of asked.split('|')) assert.equal(await fills(text), true, text)
  for (const text of other.split('|')) assert.equal(await fills(text), false, text)
})

test('"go on" keeps a purchase asked for until it is paid, refused or asked in another session', async () => {
  let session = 'one'
  let answer: unknown = { grant: {} }
  const purchase = createPurchase(
    () => session,
    () => ({ wait: async () => answer, takeChange: () => null }) as never,
  )
  const press = () =>
    purchase.atLock(
      'payment',
      {
        action: 'click',
        grant: { sessionId: session },
        target: { semantic: { redactedLabel: 'Buy now' } },
      } as never,
      new AbortController().signal,
    )

  purchase.asked('buy this')
  purchase.asked('continue')
  assert.equal(purchase.mayPay(), true)
  // Paid.
  assert.equal(await press(), 'go')
  purchase.asked('continue')
  assert.equal(purchase.mayPay(), false)
  // Refused, at the button itself and in a list.
  answer = 'cancelled'
  purchase.asked('buy this')
  assert.equal(await press(), 'cancelled')
  purchase.asked('continue')
  assert.equal(purchase.mayPay(), false)
  purchase.asked('buy this')
  purchase.declined()
  purchase.asked('go on')
  assert.equal(purchase.mayPay(), false)
  purchase.asked('buy this')
  assert.equal(purchase.mayPay(), true)
  session = 'two'
  purchase.asked('continue')
  assert.equal(purchase.mayPay(), false)
})

test('choosing the button itself, as by its number, is asking to press it', () => {
  const purchase = createPurchase(
    () => 'one',
    () => ({ wait: async () => null, takeChange: () => null }),
  )

  for (const said of ['7', 'sete', 'clique no 7']) {
    purchase.asked(said)
    assert.equal(purchase.mayPay(), false, said)
    purchase.asked(said, true)
    assert.equal(purchase.mayPay(), true, said)
  }
})
