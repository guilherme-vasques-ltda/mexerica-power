import assert from 'node:assert/strict'
import test from 'node:test'

import { AREA_OF_PAGE, hiddenAreas, setAreaHidden } from './visibility.ts'

function memory() {
  const data = new Map<string, string>()

  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  }
}

test('every area starts on, and each person turns their own off and on again', () => {
  const store = memory()

  assert.deepEqual([...hiddenAreas('ana', store)], [])
  setAreaHidden('ana', 'people', true, store)
  setAreaHidden('ana', 'agenda', true, store)
  assert.deepEqual([...hiddenAreas('ana', store)].sort(), ['agenda', 'people'])
  assert.deepEqual([...hiddenAreas('bia', store)], [], 'another person is not affected')
  setAreaHidden('ana', 'people', false, store)
  setAreaHidden('ana', 'agenda', false, store)
  assert.deepEqual([...hiddenAreas('ana', store)], [])
  assert.equal(store.data.size, 0, 'nothing is left behind once all are on')
})

test('a damaged or unknown value never hides anything by mistake', () => {
  const store = memory()

  store.setItem('mexerica.areas.hidden.ana', '{not json')
  assert.deepEqual([...hiddenAreas('ana', store)], [])
  store.setItem('mexerica.areas.hidden.ana', JSON.stringify(['notes', 'everything']))
  assert.deepEqual([...hiddenAreas('ana', store)], ['notes'])
  assert.deepEqual([...hiddenAreas('', store)], [])
})

test('each area names the page it opens', () => {
  assert.deepEqual(Object.values(AREA_OF_PAGE).sort(), ['agenda', 'notes', 'people', 'tasks'])
  assert.equal(AREA_OF_PAGE['team.schedule'], 'agenda')
})
