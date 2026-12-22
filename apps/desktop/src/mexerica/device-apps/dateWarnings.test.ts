import assert from 'node:assert/strict'
import test from 'node:test'

import { cardDateWarnings, dateWarningText } from './dateWarnings.ts'
import { parseDeviceAppCard } from './model.ts'

const card = {
  cardId: 'card-1',
  expiresAt: '2026-12-05T12:02:00Z',
  app: 'calendar',
  operation: 'update_event',
  device: 'Mac da Ana',
}
const read = (dateWarnings: unknown) =>
  cardDateWarnings({ mexericaDeviceApp: { ...card, dateWarnings } })

test('a date’s warnings are read from their codes; unknown ones and an older server add nothing', () => {
  assert.deepEqual(read(['far_future', 'in_past', 'something_new', 7]), ['in_past', 'far_future'])
  for (const value of [undefined, [], 'in_past', ['something_new']])
    assert.deepEqual(read(value), [])
  assert.deepEqual(cardDateWarnings(null), [])
  assert.equal(dateWarningText('in_past'), 'The new time has already passed.')
  assert.equal(dateWarningText('end_before_start'), 'The end is not after the start.')
})

// A Desktop from before this field reads the card as it always did.
test('the field does not change how the rest of the card is read', () => {
  const plain = parseDeviceAppCard({ mexericaDeviceApp: card })

  assert.ok(plain)
  assert.deepEqual(
    parseDeviceAppCard({ mexericaDeviceApp: { ...card, dateWarnings: ['in_past'] } }),
    plain,
  )
})
