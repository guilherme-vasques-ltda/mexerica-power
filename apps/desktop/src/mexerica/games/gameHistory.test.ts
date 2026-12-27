import assert from 'node:assert/strict'
import { test } from 'node:test'

import { packHistory, restoreHistory } from './gameHistory.ts'

import type { Game } from './project.ts'

// The original 1.0 format predates story, controls, layout and media.
const game: Game = {
  version: 1,
  title: 'Farol',
  theme: 'reef',
  speed: 2,
  lives: 4,
  levels: [
    { goal: 'collect', target: 4, seconds: 45, enemies: 1, ai: 'bounce', gravity: 0, wrap: false },
  ],
}
const hero = 'data:image/png;base64,AAAA'
const pickup = 'data:audio/mpeg;base64,AQID'

test('History keeps 1.0 games playable without injecting defaults or files', () => {
  const original = { revision: 'legacy', entries: [{ game, media: {}, test: undefined }] }
  const stored = packHistory(original)

  assert.deepEqual(stored.files, [])
  assert.deepEqual(restoreHistory(structuredClone(stored)), original)
})

test('History stores repeated files once and restores every revision independently', () => {
  const next = { ...game, levels: [{ ...game.levels[0], seconds: 60 }] }
  const history = {
    revision: 'rev-2',
    entries: [
      { game, media: { hero, gem: hero }, test: '45s' },
      { game: next, media: { hero, pickup }, test: '60s' },
    ],
  }
  const stored = packHistory(history)

  assert.deepEqual(stored.files, [hero, pickup])
  assert.deepEqual(
    stored.entries.map((e) => e.slots),
    [
      { hero: 0, gem: 0 },
      { hero: 0, pickup: 1 },
    ],
  )
  const restored = restoreHistory(structuredClone(stored))

  assert.deepEqual(restored, history)
  restored.entries[1].media.hero = 'changed'
  assert.equal(restored.entries[0].media.hero, hero)
  assert.equal(stored.files[0], hero)
})

test('History rejects broken references, unknown slots and invalid project data', () => {
  const entry = { game, slots: { hero: 0 }, test: '45s' }
  const stored = { revision: 'rev-1', entries: [entry], files: [hero] }

  for (const invalid of [
    { ...stored, entries: Array(11).fill(entry) },
    { ...stored, files: [] },
    { ...stored, files: [pickup] },
    { ...stored, files: ['https://example.org/hero'] },
    { ...stored, entries: [{ ...entry, slots: { other: 0 } }] },
    { ...stored, entries: [{ ...entry, slots: { hero: -1 } }] },
    { ...stored, entries: [{ ...entry, game: { ...game, lives: 0 } }] },
    { ...stored, entries: [{ ...entry, test: 45 }] },
    { ...stored, revision: null },
  ])
    assert.throws(
      () => restoreHistory(invalid as ReturnType<typeof packHistory>),
      /Invalid game history/,
    )
})
