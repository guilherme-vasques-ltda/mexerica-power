// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'

import { newsOnlyFields } from './view'

const saved = {
  newsRuns: [{ id: 'fire', at: new Date(), receiptChannelId: 'destination', reason: 'Quiet' }],
}

test('only the owner receives the confirmed, currently readable destination', () => {
  const names = new Map([['destination', 'Orders']])

  expect(newsOnlyFields(saved, true, names).newsRuns?.[0]).toMatchObject({
    delivery: { sessionId: 'destination', title: 'Orders' },
  })
  expect(newsOnlyFields(saved, true).newsRuns?.[0]).not.toHaveProperty('delivery')
  expect(newsOnlyFields(saved, false, names).newsRuns?.[0]).not.toHaveProperty('delivery')
  expect(newsOnlyFields(saved, false, names).newsRuns?.[0]).not.toHaveProperty('receiptChannelId')
})
