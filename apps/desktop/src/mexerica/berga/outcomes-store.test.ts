import assert from 'node:assert/strict'
import { test } from 'node:test'

import { Window } from 'happy-dom'

import {
  MAX_RESULTS,
  OUTCOMES_KEY,
  clearOutcomes,
  editOutcomes,
  outcomesOf,
  parseOutcomes,
  readOutcomes,
  showOutcomes,
  subscribeOutcomes,
} from './outcomes-store.ts'

const scope = { teamId: 'team-a', userId: 'person-a', requestId: 'request-a' }
const row = { id: 'r1', title: 'Orçamento', checked: false, sessionId: 'step-a' }

test('ignores damaged rows and limits the entries stored for each request', () => {
  assert.deepEqual(outcomesOf(parseOutcomes('{'), scope), { visible: true, rows: [] })

  const key = JSON.stringify(['team-a', 'person-a', 'request-a'])
  const raw = JSON.stringify({
    hidden: null,
    requests: {
      [key]: [{}, ...Array.from({ length: MAX_RESULTS + 1 }, (_, i) => ({ ...row, id: i + ':' }))],
    },
  })

  assert.equal(outcomesOf(parseOutcomes(raw), scope).rows.length, MAX_RESULTS)
})

test('keeps the latest list when hiding it and clears all local result text on sign-out', (ctx) => {
  const dom = new Window()

  Object.defineProperty(globalThis, 'window', { value: dom, configurable: true })
  Object.defineProperty(globalThis, 'localStorage', { value: dom.localStorage, configurable: true })
  ctx.after(() => {
    Reflect.deleteProperty(globalThis, 'window')
    Reflect.deleteProperty(globalThis, 'localStorage')
  })

  assert.ok(editOutcomes(scope, () => [row]))
  assert.ok(editOutcomes(scope, (rows) => [...rows, { ...row, id: 'r2' }]))
  assert.ok(showOutcomes(scope, false))
  assert.deepEqual(outcomesOf(parseOutcomes(readOutcomes()), scope), {
    visible: false,
    rows: [row, { ...row, id: 'r2' }],
  })
  assert.equal(
    outcomesOf(parseOutcomes(readOutcomes()), { ...scope, teamId: 'team-b' }).visible,
    true,
  )
  let updates = 0
  const stop = subscribeOutcomes(() => {
    updates++
  })

  clearOutcomes()
  stop()
  assert.equal(dom.localStorage.getItem(OUTCOMES_KEY), null)
  assert.equal(updates, 1)
})
