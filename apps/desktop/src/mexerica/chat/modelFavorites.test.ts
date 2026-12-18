import assert from 'node:assert/strict'
import test from 'node:test'

const store = new Map<string, string>()

Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  },
})

const {
  FAVORITES_KEY,
  isFavorite,
  parseFavorites,
  readFavorites,
  resetFavoritesForTest,
  toggleFavorite,
} = await import('./modelFavorites.ts')

const sol = { engine: 'provider:codex', engineLabel: 'Codex', value: 'gpt-sol', label: 'GPT Sol' }

test('a star is kept on this computer and a second press takes it away', () => {
  store.clear()
  resetFavoritesForTest()
  toggleFavorite(sol)
  assert.ok(isFavorite(readFavorites(), 'provider:codex', 'gpt-sol'))
  resetFavoritesForTest()
  assert.deepEqual(readFavorites(), [sol], 'read back from storage')
  toggleFavorite(sol)
  assert.deepEqual(readFavorites(), [])
  assert.equal(store.get(FAVORITES_KEY), '[]')
})

test('the same model on another engine is its own star', () => {
  assert.equal(isFavorite([sol], 'provider:opencode', 'gpt-sol'), false)
})

test('damaged or foreign stored values read as no favorites', () => {
  assert.deepEqual(parseFavorites('not json'), [])
  assert.deepEqual(parseFavorites('{"a":1}'), [])
  assert.deepEqual(parseFavorites(JSON.stringify([{ engine: 'x' }, sol, 3])), [sol])
})
