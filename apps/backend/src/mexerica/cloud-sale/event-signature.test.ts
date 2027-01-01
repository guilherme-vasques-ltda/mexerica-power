import { createHmac } from 'node:crypto'

import { expect, test } from 'bun:test'

import { verifyServiceEvent } from './event-signature'

const secret = 's'.repeat(40)
const now = new Date('2027-01-10T12:00:00Z')
const event = { id: 'evt_1', environment: 'test', orderId: 'order-1' }
const sign = (body: string, seconds = now.getTime() / 1000, key = secret) =>
  `t=${String(seconds)},v1=${createHmac('sha256', key)
    .update(`${String(seconds)}.${body}`)
    .digest('hex')}`

test('only a fresh, signed test notice that names one purchase is accepted', () => {
  const body = JSON.stringify(event)
  const read = (text: string, signature: string) => verifyServiceEvent(secret, text, signature, now)

  expect(read(body, sign(body))).toEqual(event as never)
  expect(read(body, sign(body, undefined, 'x'.repeat(40)))).toBeNull()
  expect(read(body, sign(body, now.getTime() / 1000 - 301))).toBeNull()
  expect(read(body, '')).toBeNull()
  expect(read(`${body} `, sign(body))).toBeNull()
  for (const other of [
    { ...event, environment: 'live' },
    { ...event, paid: true },
    { id: 'evt_1', environment: 'test' },
  ]) {
    const text = JSON.stringify(other)

    expect(read(text, sign(text))).toBeNull()
  }
  expect(read('not json', sign('not json'))).toBeNull()
})
