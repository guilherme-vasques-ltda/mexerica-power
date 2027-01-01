// The twenty payments of `payments.json`, in each place an approval is answered: the server's own
// reading of the request, in words, with its technical fields folded.
import assert from 'node:assert/strict'

import { expect, test } from 'bun:test'

import cases from '../../../../backend/src/mexerica/approval-cases/payments.json'
import { inConversation, live, SURFACES, textOf } from '../approvals/test-surfaces'

import { payLabel, paymentAction, paymentWarnings } from './payment'
import { paymentField } from './payment-field'

import type { Payment } from './payment-field'

type Case = {
  name: string
  service: string
  tool: string
  args: Record<string, unknown>
  title?: string
  input?: unknown
  payment: unknown
  sees: string[]
  button: string
}

const ALL = cases as Case[]
const titleOf = ({ title, service, tool }: Case) => title ?? `mcp__${service}__${tool}`
const inputOf = ({ input, args }: Case) => input ?? args
const shown = ({ payment, service, tool }: Case) =>
  paymentField({ ...(payment as object), service, tool }).payment!

const PLACES: Record<string, (one: Case, payment?: Payment) => Promise<string>> = {
  chat: (one, payment = shown(one)) =>
    textOf(SURFACES.chat({ title: titleOf(one), description: 'x', input: inputOf(one), payment })),
  inbox: (one, payment = shown(one)) =>
    textOf(SURFACES.inbox({ title: titleOf(one), description: 'x', input: inputOf(one), payment })),
  conversation: (one, payment = shown(one)) =>
    inConversation(live('Pay a friend', inputOf(one), titleOf(one), 'openab:w', payment)),
}

/** The conversation's own test has no Agent's name around it. */
const named = (place: string, text: string) =>
  place === 'conversation'
    ? text.replace(/^Nina wants to pay /u, 'Pay ').replace(/^Nina wants to make/u, 'Make')
    : text

for (const [place, draw] of Object.entries(PLACES))
  for (const one of ALL)
    test(`${place}: ${one.name}`, async () => {
      const text = await draw(one)

      for (const seen of one.sees)
        assert.ok(text.includes(named(place, seen)), `${named(place, seen)} is not in: ${text}`)
      assert.ok(text.includes(`${one.button}Don't pay`), text)
      assert.ok(text.includes('Nothing is paid before your answer.'))
      for (const technical of ['idempotency', 'mcp__', '"amount"', one.tool, 'Approve once'])
        assert.ok(!text.includes(technical), `${technical} is in: ${text}`)
    })

const [ORDINARY] = ALL

test('a payment asked for again, or changed, says so in a whole sentence above its buttons', async () => {
  const notices = {
    again: ['The Agent may already have done this before it stopped. Do it again?', 'Pay again'],
    repeated: [
      'The same payment was already requested in this conversation. Pay again?',
      'Pay again',
    ],
    changed: ['This request changed after your OK. Pay with these details?', 'Pay R$150.00'],
  } as const

  for (const [notice, [sentence, button]] of Object.entries(notices))
    for (const [place, draw] of Object.entries(PLACES)) {
      const text = await draw(ORDINARY!, { ...shown(ORDINARY!), notice: notice as 'again' })

      assert.ok(text.includes(sentence), `${place}: ${text}`)
      assert.ok(text.includes(`${button}Don't pay`), `${place}: ${text}`)
      assert.ok(text.indexOf(sentence) < text.indexOf("Don't pay"))
    }
})

test("the server's own card says the payment, never the line it sends to older apps", async () => {
  const line = '"amount":150 · Pay again? · pay_invoice {"amount":150}'
  const payment = { ...shown(ORDINARY!), notice: 'repeated', sent: '{"amount":150}' }
  const input = { title: line, deviceId: 'again', access: 'command', command: line, payment }
  const text = await inConversation(live('confirm_again', input, line, 'openab:c', payment))

  assert.ok(text.includes('Pay R$150.00'))
  assert.ok(text.includes('Make a payment'))
  assert.ok(!text.includes('pay_invoice'), text)
})

test('a server that sends no payment, or one this app cannot read, keeps the common card', async () => {
  for (const sent of [undefined, null, 'x', [], { amount: 150 }, { more: [['a']] }]) {
    expect(paymentField(sent)).toEqual({})
    const text = await inConversation(
      live('pay', ORDINARY!.args, titleOf(ORDINARY!), 'openab:w', sent),
    )

    assert.ok(text.includes('Approve once'))
    assert.ok(text.includes('b7f1c2'))
  }
  // A mark from a newer server is left out, and the rest still reads.
  expect(paymentField({ amount: '1', notice: 'later', other: 1 })).toEqual({
    payment: { amount: '1' },
  })
})

test('an input cut on its way is never approved, whatever its payment says', async () => {
  const cut = `${'x'.repeat(8000)}…`
  const payment = shown(ORDINARY!)
  const text = await textOf(SURFACES.chat({ title: 'mcp__a__pay', input: cut, payment }))

  assert.ok(!/Approve|Pay R\$150\.00Don/u.test(text), text)
})

test('with nothing said, each part is missing and the press says so', () => {
  expect(paymentAction({})).toBe('Make a payment')
  expect(payLabel({})).toBe('Pay anyway')
  expect(paymentWarnings({})).toEqual([
    'The request does not say the amount or who receives it. Pay anyway?',
  ])
})
