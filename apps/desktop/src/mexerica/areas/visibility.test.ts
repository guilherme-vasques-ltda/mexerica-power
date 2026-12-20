import assert from 'node:assert/strict'
import test from 'node:test'

import { AREA_OF_PAGE, hiddenAreas, setAreaHidden, syncAreas } from './visibility.ts'

import type { AreasPlace, AreasSend } from './visibility.ts'

import type { AreasReply, AreasRequest } from '../../../../../packages/personal-areas/src/areas.ts'

const ONE = 'https://one.invalid'
const key = (kind: 'hidden' | 'pending', userId: string, server = ONE) =>
  `mexerica.areas.${kind}.${encodeURIComponent(server)}.${userId}`

function at(storage: ReturnType<typeof memory>, send?: AreasSend, server = ONE): AreasPlace {
  return { storage, server, send }
}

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

  assert.deepEqual([...hiddenAreas('ana', at(store))], [])
  setAreaHidden('ana', 'people', true, at(store))
  setAreaHidden('ana', 'agenda', true, at(store))
  assert.deepEqual([...hiddenAreas('ana', at(store))].sort(), ['agenda', 'people'])
  assert.deepEqual([...hiddenAreas('bia', at(store))], [], 'another person is not affected')
  setAreaHidden('ana', 'people', false, at(store))
  setAreaHidden('ana', 'agenda', false, at(store))
  assert.deepEqual([...hiddenAreas('ana', at(store))], [])
  assert.equal(store.data.size, 0, 'nothing is left behind once all are on')
})

test('a damaged or unknown value never hides anything by mistake', () => {
  const store = memory()

  store.setItem(key('hidden', 'ana'), '{not json')
  assert.deepEqual([...hiddenAreas('ana', at(store))], [])
  store.setItem(key('hidden', 'ana'), JSON.stringify(['notes', 'everything']))
  assert.deepEqual([...hiddenAreas('ana', at(store))], ['notes'])
  assert.deepEqual([...hiddenAreas('', at(store))], [])
})

test('each area names the page it opens', () => {
  assert.deepEqual(Object.values(AREA_OF_PAGE).sort(), ['agenda', 'notes', 'people', 'tasks'])
  assert.equal(AREA_OF_PAGE['team.schedule'], 'agenda')
})

function server(initial: string[], status = 200) {
  const state = { hidden: [...initial], calls: [] as string[] }
  const send = (request: AreasRequest): Promise<AreasReply> => {
    state.calls.push(request.kind)
    if (status !== 200) return Promise.resolve({ ok: false, status })
    if (request.kind === 'put') state.hidden = [...request.hidden]

    return Promise.resolve({ ok: true, hidden: [...state.hidden] })
  }

  return { state, send }
}

test('the server holds the choice, and keys this app does not know survive a change', async () => {
  const store = memory()
  const remote = server(['notes', 'future-area'])

  await syncAreas('ana', at(store, remote.send))
  assert.deepEqual([...hiddenAreas('ana', at(store))], ['notes'])
  await setAreaHidden('ana', 'people', true, at(store, remote.send))
  assert.deepEqual(remote.state.hidden.sort(), ['future-area', 'notes', 'people'])
  await setAreaHidden('ana', 'notes', false, at(store, remote.send))
  assert.deepEqual(remote.state.hidden.sort(), ['future-area', 'people'])
  assert.equal(store.data.has(key('pending', 'ana')), false)
})

test('an older server without the switch keeps the choice on this computer only', async () => {
  const store = memory()
  const old = server([], 404)

  await setAreaHidden('bia', 'agenda', true, at(store, old.send))
  await syncAreas('bia', at(store, old.send))
  assert.deepEqual([...hiddenAreas('bia', at(store))], ['agenda'])
  assert.equal(store.data.has(key('pending', 'bia')), false)
})

test('a change made with no answer is sent before the server can overwrite it', async () => {
  const store = memory()
  const offline = server([], 0)

  await setAreaHidden('caio', 'tasks', true, at(store, offline.send))
  assert.equal(store.data.get(key('pending', 'caio')), '1')
  const back = server([])

  await syncAreas('caio', at(store, back.send))
  assert.deepEqual(back.state.calls, ['put'])
  assert.deepEqual(back.state.hidden, ['tasks'])
  assert.deepEqual([...hiddenAreas('caio', at(store))], ['tasks'])
  assert.equal(store.data.has(key('pending', 'caio')), false)
})

test('the same person id on another server keeps its own choice', async () => {
  const store = memory()
  const first = server(['people'])
  const copy = server([])

  await syncAreas('dani', at(store, first.send))
  await syncAreas('dani', at(store, copy.send, 'https://copy.invalid'))
  assert.deepEqual([...hiddenAreas('dani', at(store))], ['people'])
  assert.deepEqual([...hiddenAreas('dani', at(store, undefined, 'https://copy.invalid'))], [])
  await setAreaHidden('dani', 'notes', true, at(store, undefined, 'https://copy.invalid'))
  await syncAreas('dani', at(store, first.send))
  assert.deepEqual(first.state.hidden, ['people'], 'a change on one server never reaches the other')
})
