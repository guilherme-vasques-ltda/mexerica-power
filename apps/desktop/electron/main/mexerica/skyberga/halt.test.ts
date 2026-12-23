// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { SessionSnapshot } from '../../../../../../packages/skyberga/src/v1.3.ts'

import { createHalt } from './halt.ts'

const tick = () => new Promise<void>((resolve) => setImmediate(resolve))

function rig(haltMs?: number) {
  let publish = (_: SessionSnapshot) => {}
  const halt = createHalt(
    {
      subscribe(listener) {
        publish = listener

        return () => {
          publish = () => {}
        }
      },
    },
    haltMs,
  )
  const state = (next: string) => publish({ state: next } as SessionSnapshot)
  const calls: string[] = []
  const hook = (name: string) => {
    const answers: { resolve: () => void; reject: (error: Error) => void }[] = []
    const off = halt.onHalt({
      stop: () => {
        calls.push(name + ' stop')

        return new Promise<void>((resolve, reject) => {
          answers.push({ resolve, reject })
        })
      },
      go: () => {
        calls.push(name + ' go')
      },
    })

    return { answers, off }
  }

  return { halt, state, calls, hook }
}

test('it is paused only when every executor stopped, and each is asked once', async () => {
  const r = rig()
  const a = r.hook('a')
  const b = r.hook('b')

  assert.equal(r.halt.halt(), 'running')
  r.state('paused_human')
  r.state('paused_human')
  assert.deepEqual(r.calls, ['a stop', 'b stop'])
  assert.equal(r.halt.halt(), 'stopping')
  a.answers[0].resolve()
  await tick()
  assert.equal(r.halt.halt(), 'stopping')
  b.answers[0].resolve()
  await tick()
  assert.equal(r.halt.halt(), 'stopped')
  r.state('idle')
  assert.deepEqual(r.calls.slice(2), ['a go', 'b go'])
  assert.equal(r.halt.halt(), 'running')
})

test('with no executor outside the session, a pause is a pause at once', () => {
  const r = rig()

  r.state('paused_human')
  assert.equal(r.halt.halt(), 'stopped')
})

test('the go-ahead waits for the stop, and a new pause meanwhile keeps the same stop', async () => {
  const r = rig()
  const a = r.hook('a')

  r.state('paused_human')
  r.state('idle')
  await tick()
  assert.deepEqual(r.calls, ['a stop'])
  r.state('paused_human')
  a.answers[0].resolve()
  await tick()
  assert.deepEqual(r.calls, ['a stop'])
  assert.equal(r.halt.halt(), 'stopped')
  r.state('stopped')
  assert.deepEqual(r.calls, ['a stop', 'a go'])
})

test('an executor that refuses or never answers leaves the stop unconfirmed', async () => {
  const refused = rig()
  const a = refused.hook('a')
  let changes = 0

  refused.halt.onHaltChange(() => changes++)
  refused.state('paused_human')
  a.answers[0].reject(new Error('no answer from Chrome'))
  await tick()
  assert.equal(refused.halt.halt(), 'unconfirmed')
  assert.equal(changes, 2)

  const silent = rig(5)

  silent.hook('b')
  silent.state('paused_human')
  await new Promise<void>((resolve) => setTimeout(resolve, 30))
  assert.equal(silent.halt.halt(), 'unconfirmed')
  silent.state('idle')
  assert.deepEqual(silent.calls, ['b stop', 'b go'])
})

test('an executor that arrives during a pause is stopped too, and one that left is not called', async () => {
  const r = rig()

  r.state('paused_human')
  const a = r.hook('a')

  assert.deepEqual(r.calls, ['a stop'])
  a.answers[0].resolve()
  await tick()
  a.off()
  r.state('idle')
  assert.deepEqual(r.calls, ['a stop'])
})

test('closing the app lets a stopped executor go', async () => {
  const r = rig()
  const a = r.hook('a')

  r.state('paused_human')
  a.answers[0].resolve()
  await tick()
  r.halt.dispose()
  assert.deepEqual(r.calls, ['a stop', 'a go'])
})
