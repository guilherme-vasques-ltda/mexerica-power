import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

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
