import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  captureWorkPosition,
  createWorkListMemory,
  restoreWorkPosition,
} from './work-list-memory.ts'

function list(refs: string[], scrollTop = 0) {
  const rect = (top: number, height: number) => ({ top, bottom: top + height })
  const view = {
    scrollTop,
    clientHeight: 100,
    scrollHeight: refs.length * 50,
    getBoundingClientRect: () => rect(0, 100),
    querySelectorAll: () =>
      refs.map((ref, index) => ({
        dataset: { workRef: ref },
        getBoundingClientRect: () => rect(index * 50 - view.scrollTop, 50),
      })),
  }

  return view as unknown as HTMLElement
}

test('a return to project A places its anchor at the same offset after a new item above it', () => {
  const memory = createWorkListMemory()
  const position = captureWorkPosition(list(['a', 'b', 'c', 'd'], 65))

  memory.write('team', 'A', { only: 'review', readyOpen: true, position })
  memory.write('team', 'B', { only: 'working' })
  assert.deepEqual(memory.read('team', 'A'), { only: 'review', readyOpen: true, position })
  assert.equal(memory.read('another-team', 'A').only, 'all')

  const partial = list(['new', 'a'])

  assert.equal(restoreWorkPosition(partial, position, false), false)
  assert.equal(partial.scrollTop, 0)
  const full = list(['new', 'a', 'b', 'c', 'd'])

  assert.equal(restoreWorkPosition(full, position, true), true)
  assert.deepEqual(captureWorkPosition(full), { top: 115, anchor: { ref: 'b', offset: -15 } })
})

test('a removed card uses one bounded fallback and revoking access forgets the project', () => {
  const memory = createWorkListMemory()
  const position = { top: 250, anchor: { ref: 'missing', offset: -20 } }

  memory.write('team', 'A', { position })
  const shorter = list(['a', 'b', 'c'])

  assert.equal(restoreWorkPosition(shorter, position, true), true)
  assert.equal(shorter.scrollTop, 50)
  memory.keepVisible('team', new Set(['B']))
  memory.write('team', 'A', { position })
  assert.equal(memory.read('team', 'A').position, undefined)
  assert.equal(createWorkListMemory().read('team', 'B').position, undefined)
})
