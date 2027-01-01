import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { hiddenModels } from './catalog-models.ts'
import {
  chooseVisibility,
  observeModels,
  readModelVisibility,
  visibleModels,
  writeModelVisibility,
} from './model-visibility.ts'

test('new models are visible by default; hiding one survives removal and rediscovery', () => {
  const first = observeModels({ showNew: true, seen: [], available: [] }, ['studio/a', 'studio/b'])
  const changed = chooseVisibility(first, { visible: ['studio/a'], showNew: true })

  assert.deepEqual(visibleModels(first), ['studio/a', 'studio/b'])
  assert.deepEqual(visibleModels(changed), ['studio/a'])
  const missing = observeModels(changed, ['studio/a', 'studio/c'])

  assert.deepEqual(visibleModels(missing), ['studio/a', 'studio/c'])
  assert.deepEqual(visibleModels(observeModels(missing, ['studio/a', 'studio/b', 'studio/c'])), [
    'studio/a',
    'studio/c',
  ])
})

test('manual mode leaves new models unchecked, and marking all does not choose future models', () => {
  const first = observeModels({ showNew: true, seen: [], available: [] }, ['provider/original'])
  const none = chooseVisibility(first, { visible: [], showNew: false })
  const fresh = observeModels(none, [
    'provider/original',
    'provider/new',
    'provider/new',
    '<invalid>',
  ])

  assert.deepEqual(visibleModels(fresh), [])
  const all = chooseVisibility(fresh, { visible: fresh.available, showNew: false })

  assert.deepEqual(visibleModels(observeModels(all, [...all.available, 'provider/future'])), [
    'provider/original',
    'provider/new',
  ])
  assert.throws(() => chooseVisibility(all, { visible: ['unknown'], showNew: false }))
})

test('the selection is a local file per connection and rejects an aliased file', (t) => {
  const first = mkdtempSync(join(tmpdir(), 'fixture-models-'))
  const second = mkdtempSync(join(tmpdir(), 'fixture-models-'))

  t.after(() => {
    rmSync(first, { recursive: true, force: true })
    rmSync(second, { recursive: true, force: true })
  })
  const initial = ['provider/model']
  const settings = chooseVisibility(readModelVisibility(first, initial), {
    visible: [],
    showNew: false,
  })

  writeModelVisibility(first, settings)
  assert.deepEqual(readModelVisibility(first, initial), settings)
  assert.deepEqual(visibleModels(readModelVisibility(second, initial)), initial)
  writeFileSync(join(first, 'fixture-other.json'), JSON.stringify(settings))
  symlinkSync(join(first, 'fixture-other.json'), join(second, 'model-visibility.json'))
  assert.throws(() => readModelVisibility(second, initial))
})

test('output types survive a save and only listed models with a known type keep one', () => {
  const folder = mkdtempSync(join(tmpdir(), 'model-kinds-'))

  try {
    const listed = observeModels({ showNew: true, seen: [], available: [] }, ['lab/a', 'lab/b'], {
      'lab/b': 'image',
      'lab/gone': 'video',
      'lab/a': 'smell' as never,
    })

    assert.deepEqual(listed.kinds, { 'lab/b': 'image' })
    writeModelVisibility(folder, chooseVisibility(listed, { visible: ['lab/a'], showNew: true }))
    assert.deepEqual(readModelVisibility(folder, []).kinds, { 'lab/b': 'image' })
    assert.equal(observeModels(listed, ['lab/a']).kinds, undefined)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

test('batch, free and TEE copies and non-text models arrive hidden but can be chosen', () => {
  const listed = observeModels(
    { showNew: true, seen: [], available: [] },
    ['lab/a', 'lab/a:batch', 'lab/a:free', 'lab/a:tee', 'lab/picture'],
    { 'lab/picture': 'image' },
  )

  assert.deepEqual(visibleModels(listed), ['lab/a'])
  const chosen = chooseVisibility(listed, { visible: ['lab/a', 'lab/a:free'], showNew: true })

  assert.deepEqual(visibleModels(observeModels(chosen, chosen.available, chosen.kinds)), [
    'lab/a',
    'lab/a:free',
  ])
})

test('only what the person hid from Mexerica AI is told to the other engines', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'hidden-models-'))

  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const seen = observeModels({ showNew: true, seen: [], available: [] }, ['fast', 'slow'])
  const managed = { kind: 'managed', model: 'fast' } as Parameters<typeof hiddenModels>[1]
  const card = { kind: 'card', model: 'fast' } as Parameters<typeof hiddenModels>[1]

  writeModelVisibility(folder, seen)
  assert.equal(hiddenModels(folder, managed), undefined)
  writeModelVisibility(folder, chooseVisibility(seen, { visible: ['fast'], showNew: true }))
  assert.deepEqual(hiddenModels(folder, managed), ['slow'])
  assert.equal(hiddenModels(folder, card), undefined)
})
