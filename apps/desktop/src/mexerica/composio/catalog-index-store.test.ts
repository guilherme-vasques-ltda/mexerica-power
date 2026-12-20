import assert from 'node:assert/strict'
import { test } from 'node:test'

import { readStoredIndex, saveStoredIndex } from './catalog-index-store.ts'

function memory(): Storage {
  const values = new Map<string, string>()

  return {
    get length() {
      return values.size
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => values.delete(key),
    setItem: (key, value) => values.set(key, value),
  }
}

const notion = {
  slug: 'notion',
  name: 'Notion',
  description: '',
  logoUrl: null,
  authState: 'composio_managed' as const,
  category: 'document',
}

test('a saved catalog list comes back for its team only', () => {
  const storage = memory()

  saveStoredIndex('team-a', [notion], 42, storage)
  assert.deepEqual(readStoredIndex('team-a', storage), { items: [notion], savedAt: 42 })
  assert.equal(readStoredIndex('team-b', storage), null)
})

test('an unreadable or tampered saved list counts as nothing, and bad rows are dropped', () => {
  const storage = memory()

  storage.setItem('mexerica.catalog-index.v1:team', '{not json')
  assert.equal(readStoredIndex('team', storage), null)
  storage.setItem('mexerica.catalog-index.v1:team', JSON.stringify({ items: 'x', savedAt: 1 }))
  assert.equal(readStoredIndex('team', storage), null)
  storage.setItem(
    'mexerica.catalog-index.v1:team',
    JSON.stringify({ items: [notion, { slug: '../x', name: 1 }], savedAt: 1 }),
  )
  assert.deepEqual(readStoredIndex('team', storage)?.items, [notion])
})

test('a full storage does not break saving', () => {
  const storage = {
    ...memory(),
    setItem: () => {
      throw new Error('quota')
    },
  } as Storage

  assert.doesNotThrow(() => saveStoredIndex('team', [notion], 1, storage))
})
