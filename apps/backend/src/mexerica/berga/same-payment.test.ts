import { expect, test } from 'bun:test'

import { paymentOf, samePayment } from './same-payment'

const hashed = (value: unknown) => Bun.hash(JSON.stringify(value)).toString(16).padStart(16, '0')
const same = (before: unknown, next: unknown) =>
  samePayment(paymentOf(before, hashed), paymentOf(next, hashed))
const bill = { amount: 50, currency: 'BRL', to: 'sol@acme.test', description: 'Rent' }

test('what only marks the request does not make another payment', () => {
  for (const field of [
    'idempotency_key',
    'idempotencyKey',
    'Idempotency-Key',
    'dedupe_id',
    'nonce',
    'request_id',
    'x-request-id',
    'clientRequestId',
    'client_token',
    'correlation_id',
    'trace_id',
    'tool_call_id',
    'timestamp',
    'requested_at',
    'requestTime',
    'sentAt',
    'retry_count',
  ]) {
    expect([field, same({ ...bill, [field]: 1 }, { ...bill, [field]: 2 })]).toEqual([field, true])
    // Without an amount or a place too: nothing else differs.
    expect(same({ invoice: '1', [field]: 1 }, { [field]: 2, invoice: '1' })).toBe(true)
    expect(same({ invoice: '1', [field]: 1 }, { invoice: '2', [field]: 1 })).toBe(false)
  }
  const nested = (key: string) => ({
    headers: { 'Idempotency-Key': key },
    body: JSON.stringify({ ...bill, metadata: { request_id: key } }),
  })

  expect(same(nested('a'), nested('b'))).toBe(true)
})

test('another amount, currency, place, account, bill or description is another payment', () => {
  for (const other of [
    { amount: 51 },
    { currency: 'USD' },
    { to: 'ana@acme.test' },
    { description: 'Water' },
  ])
    expect(same(bill, { ...bill, ...other })).toBe(false)
  for (const field of ['from_account', 'account', 'invoice', 'order_id', 'payment_method', 'sku'])
    expect([field, same({ ...bill, [field]: 'a' }, { ...bill, [field]: 'b' })]).toEqual([
      field,
      false,
    ])
  // When to pay is not when it was asked for.
  expect(same({ invoice: '1', send_at: 'a' }, { invoice: '1', send_at: 'b' })).toBe(false)
  expect(same({ payment_request_id: 'a' }, { payment_request_id: 'b' })).toBe(false)
  expect(same({ sku: 'a', amount: 5 }, { sku: 'b', amount: 5 })).toBe(false)
})

test('the same amount to the same place, with a doubt, is taken as the same', () => {
  expect(same({ ...bill, reference: 'a' }, { ...bill, reference: 'b' })).toBe(true)
  expect(same({ ...bill, due_date: '01-05' }, { ...bill, due_date: '01-06' })).toBe(true)
  expect(same({ amount: 50, to: 'sol@acme.test' }, bill)).toBe(true)
  for (const amount of ['50', '50.00', '50,00', ' 50 '])
    expect(same(bill, { ...bill, amount, to: 'Sol@Acme.test' })).toBe(true)
  // A doubt alone is not enough: an amount and a place have to be there, and be the same.
  expect(same({ amount: 50, reference: 'a' }, { amount: 50, reference: 'b' })).toBe(false)
  expect(same({ to: 'sol@acme.test', x: 1 }, { to: 'sol@acme.test', x: 2 })).toBe(false)
  expect(
    same(
      { currency: 'BRL', to: 'sol@acme.test', x: 1 },
      { currency: 'BRL', to: 'sol@acme.test', x: 2 },
    ),
  ).toBe(false)
  expect(same({ amount: 50, to: 'acc 001' }, { amount: 50, to: 'acc 1' })).toBe(false)
})

test('the amount and the place are kept however much else there is', () => {
  const items = Array.from({ length: 300 }, (_, row) => ({ sku: row }))

  expect(same({ items, ...bill, reference: 1 }, { items, ...bill, reference: 2 })).toBe(true)
  const { says } = paymentOf({ items, ...bill }, hashed)

  expect(says).toHaveLength(50)
  expect(JSON.stringify(says)).not.toMatch(/sol|amount|Rent/u)
})

test("the caller's own number for a request does not make another payment", () => {
  const payout = (batch: string, item: string) => ({
    sender_batch_header: { sender_batch_id: batch },
    items: [
      {
        receiver: 'sol@acme.test',
        amount: { value: '50.00', currency: 'USD' },
        sender_item_id: item,
      },
    ],
  })

  expect(same(payout('a', '1'), payout('b', '2'))).toBe(true)
  expect(same(payout('a', '1'), payout('a', '2'))).toBe(true)
  for (const field of [
    'client_order_id',
    'newClientOrderId',
    'merchantReference',
    'customerTransactionId',
  ])
    expect([field, same({ ...bill, [field]: 'a' }, { ...bill, [field]: 'b' })]).toEqual([
      field,
      true,
    ])
  const inside = (reference: string) => ({ amount: 50, recipient: { iban: 'X1', reference } })

  expect(same(inside('a'), inside('b'))).toBe(true)
  const payroll = (ref: string, last = 1) => ({
    batch_ref: ref,
    payments: Array.from({ length: 60 }, (_, at) => ({
      to: `p${String(at)}@acme.test`,
      amount: at === 59 ? last : 1,
    })),
  })

  expect(same(payroll('a'), payroll('b'))).toBe(true)
  expect(same(payroll('a'), payroll('b', 2))).toBe(false)
  for (const field of ['order_id', 'customer_id', 'invoice', 'wallet_id'])
    expect([field, same({ ...bill, [field]: 'a' }, { ...bill, [field]: 'b' })]).toEqual([
      field,
      false,
    ])
})
