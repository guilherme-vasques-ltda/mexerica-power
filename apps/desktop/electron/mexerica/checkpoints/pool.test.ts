import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'

import { CheckpointPool } from './pool.ts'
import { sandbox } from './test-helpers.ts'

const WORKER = `
import { parentPort } from 'node:worker_threads'
parentPort.on('message', (message) => {
  if ('abort' in message) return
  const [label, ms] = message.args
  if (message.op === 'crash') throw new Error('boom')
  setTimeout(() => parentPort.postMessage({ id: message.id, ok: message.op !== 'fail', value: label }), ms)
})
`

function pool(t: { after: (fn: () => void) => void }) {
  const box = sandbox()
  const file = path.join(box.dir, 'worker.mjs')

  writeFileSync(file, WORKER)
  const made = new CheckpointPool(pathToFileURL(file))

  t.after(() => {
    void made.close()
    box.done()
  })

  return made
}

test('one folder runs one step at a time, in order; other folders do not wait', async (t) => {
  const copies = pool(t)
  const order: string[] = []
  const track = (p: Promise<string>) => p.then((label) => void order.push(label))

  await Promise.all([
    track(copies.run('a', 'op', ['a-slow', 60])),
    track(copies.run('a', 'op', ['a-fast', 1])),
    track(copies.run('b', 'op', ['b', 1])),
  ])
  assert.deepEqual(order, ['b', 'a-slow', 'a-fast'])
})

test('a failed step does not stop the folder queue', async (t) => {
  const copies = pool(t)

  await assert.rejects(copies.run('a', 'fail', ['x', 1]), /Copy failed/)
  assert.equal(await copies.run('a', 'op', ['after', 1]), 'after')
  assert.equal(copies.available, true)
})

test('a worker that breaks turns copies off for the session', async (t) => {
  const copies = pool(t)

  await assert.rejects(copies.run('a', 'crash', ['x', 1]))
  assert.equal(copies.available, false)
  await assert.rejects(copies.run('a', 'op', ['y', 1]), /Copies are off/)
})

test('a worker that cannot start turns copies off', async (t) => {
  const box = sandbox()

  t.after(box.done)
  const copies = new CheckpointPool(pathToFileURL(path.join(box.dir, 'missing.mjs')))

  await assert.rejects(copies.run('a', 'op', ['x', 1]))
  assert.equal(copies.available, false)
})
