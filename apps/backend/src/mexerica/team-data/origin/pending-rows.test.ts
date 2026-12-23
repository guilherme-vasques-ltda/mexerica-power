import { expect, test } from 'bun:test'

import { pendingCollections } from './catalog'
import { PENDING_ACCOUNT_ROWS, PENDING_TEAM_ROWS, UNFOUND_ACCOUNT_ROWS } from './pending-rows'

const sorted = (names: string[]) => names.toSorted((a, b) => a.localeCompare(b, 'en'))

test('every collection with no eraser for a team says how its rows are found', () => {
  expect(sorted(Object.keys(PENDING_TEAM_ROWS))).toEqual(sorted(pendingCollections('team')))
})

test('every collection with no eraser for an account says how its rows are found, or why not', () => {
  const known = [...Object.keys(PENDING_ACCOUNT_ROWS), ...Object.keys(UNFOUND_ACCOUNT_ROWS)]

  expect(sorted(known)).toEqual(sorted(pendingCollections('account')))
})
