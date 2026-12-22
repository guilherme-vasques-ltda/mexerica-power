import assert from 'node:assert/strict'
import { test } from 'node:test'

import { listedSources, nextStop, SEARCH_FILTERS, shownFilters } from './searchFilter.ts'

import type { SourceItem } from './sources/types.ts'

test('a source has a chip once it found something, or while it is the one chosen', () => {
  const found = { wiki: { count: 2, more: false }, notes: { count: 0, more: false } }

  assert.deepEqual(shownFilters('all', found), [...SEARCH_FILTERS, 'wiki'])
  assert.deepEqual(shownFilters('files', {}), [...SEARCH_FILTERS, 'files'])
})

test('Tab walks the chips, then People, and comes around both ways', () => {
  const chips = shownFilters('all', { wiki: { count: 2, more: false } })

  assert.equal(nextStop(chips, 'all', false), 'bots')
  assert.equal(nextStop(chips, 'inbox', false), 'wiki')
  assert.equal(nextStop(chips, 'wiki', false), 'people')
  assert.equal(nextStop(chips, 'people', false), 'all')
  assert.equal(nextStop(chips, 'all', true), 'people')
  assert.equal(nextStop(chips, 'people', true), 'wiki')
})

test('together each source lists a few rows; chosen, all of them and no other', () => {
  const items = Array.from({ length: 8 }, (_, at) => ({ key: String(at) }) as SourceItem)
  const found = { items, count: 8, more: false, unseen: [] }
  const groups = [
    { key: 'wiki' as const, found },
    { key: 'skills' as const, found },
  ]
  const sizes = (list: typeof groups) => list.map((group) => [group.key, group.found.items.length])

  assert.deepEqual(sizes(listedSources(groups, 'all') as typeof groups), [
    ['wiki', 5],
    ['skills', 5],
  ])
  assert.deepEqual(sizes(listedSources(groups, 'skills') as typeof groups), [['skills', 8]])
  assert.deepEqual(listedSources(groups, 'bots'), [])
})
