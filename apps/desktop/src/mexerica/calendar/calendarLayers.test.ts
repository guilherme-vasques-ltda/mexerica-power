import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

const store = new Map<string, string>()

mock.module('../../app/localStorage.ts', {
  namedExports: {
    readLocalStorage: (key: string) => store.get(key) ?? null,
    writeLocalStorage: (key: string, value: string) => store.set(key, value),
  },
})
const { readHiddenLayers, writeHiddenLayers } = await import('./calendarSources.ts')

test('every kind of event shows until the person unticks it', () => {
  assert.deepEqual([...readHiddenLayers('alpha')], [])
})

test('the choice is kept per team and survives a reload', () => {
  writeHiddenLayers('alpha', new Set(['loops']))

  assert.deepEqual([...readHiddenLayers('alpha')], ['loops'])
  assert.deepEqual([...readHiddenLayers('beta')], [])
})

test('a saved kind this app does not know, or a broken value, is ignored', () => {
  store.set(
    'mexerica.automationCalendar.hiddenLayers.gamma',
    '["loops","weather",3,"tasks","google"]',
  )
  store.set('mexerica.automationCalendar.hiddenLayers.delta', '{oops')

  assert.deepEqual([...readHiddenLayers('gamma')], ['loops', 'tasks', 'google'])
  assert.deepEqual([...readHiddenLayers('delta')], [])
})
