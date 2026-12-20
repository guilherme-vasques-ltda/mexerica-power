import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createSaver } from './saver.ts'

import type { SaveResult } from './saver.ts'

const fields = (body: string) => ({ title: 'Nota A', body, category: '' })

function manual() {
  const calls: { body: string; baseRev: number; answer: (result: SaveResult) => void }[] = []
  const saver = createSaver(
    { rev: 1, fields: fields('') },
    (sent, baseRev) =>
      new Promise((resolve) => calls.push({ body: sent.body, baseRev, answer: resolve })),
    () => {},
  )

  return { saver, calls }
}

const tick = () => new Promise((resolve) => setImmediate(resolve))

test('a late reply never replaces newer typing, and the newer text follows on the new revision', async () => {
  const { saver, calls } = manual()

  saver.edit(fields('A'))
  const done = saver.flush()

  saver.edit(fields('AB'))
  assert.equal(saver.flush(), done, 'one request at a time')
  assert.equal(calls.length, 1)
  calls[0]?.answer({ kind: 'saved', rev: 2 })
  await tick()
  assert.equal(saver.draft.body, 'AB')
  assert.deepEqual([calls[1]?.body, calls[1]?.baseRev], ['AB', 2])
  calls[1]?.answer({ kind: 'saved', rev: 3 })
  assert.equal(await done, 'saved')
  assert.deepEqual(saver.base, { rev: 3, fields: fields('AB') })
})

test('a failure keeps the text, and a conflict waits for a choice', async () => {
  const { saver, calls } = manual()

  saver.edit(fields('texto'))
  const failed = saver.flush()

  calls[0]?.answer({ kind: 'failed' })
  assert.equal(await failed, 'failed')
  assert.equal(saver.draft.body, 'texto')
  const retried = saver.flush()

  calls[1]?.answer({ kind: 'conflict' })
  assert.equal(await retried, 'conflict')
  assert.equal(await saver.flush(), 'conflict')
  assert.equal(calls.length, 2)
  saver.rebase({ rev: 5, fields: fields('do outro lado') }, true)
  assert.equal(saver.status, 'dirty')
  const kept = saver.flush()

  assert.deepEqual([calls[2]?.body, calls[2]?.baseRev], ['texto', 5])
  calls[2]?.answer({ kind: 'saved', rev: 6 })
  assert.equal(await kept, 'saved')
  saver.rebase({ rev: 7, fields: fields('servidor') }, false)
  assert.equal(saver.draft.body, 'servidor')
  assert.equal(saver.status, 'saved')
})

test('a change of color, pin or archive alone is a change to save', () => {
  const { saver } = manual()

  saver.edit({ ...fields(''), color: 'yellow' })
  assert.equal(saver.status, 'dirty')
  saver.edit(fields(''))
  assert.equal(saver.status, 'saved')
  saver.edit({ ...fields(''), pinned: true })
  assert.equal(saver.status, 'dirty')
  saver.edit({ ...fields(''), archived: true })
  assert.equal(saver.status, 'dirty')
})
