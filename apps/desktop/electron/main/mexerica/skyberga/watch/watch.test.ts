// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'
import type { TestContext } from 'node:test'
import { createWatch, WATCH_HOUR_MS, WATCH_INTERVAL_MS } from './watch.ts'
import type { WatchRead } from './watch.ts'
import type { WatchPhase } from '../../../../../../../packages/skyberga/src/watch.ts'

const text = (...lines: string[]): WatchRead => ({ kind: 'text', lines })
const flush = () => new Promise<void>((resolve) => setImmediate(resolve))

function setup(t: TestContext, first: WatchRead) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 })
  let answer = first
  const phases: WatchPhase[] = []
  const read = t.mock.fn(async (_target: number, _signal: AbortSignal) => answer)
  const assess = t.mock.fn(async () => false)
  const watch = createWatch({
    read,
    match: (condition, fresh) => (fresh.includes(condition) ? 'found' : 'uncertain'),
    assess,
    changed: (state) => phases.push(state?.phase ?? 'stopped'),
  })
  const next = async (reply: WatchRead) => {
    answer = reply
    t.mock.timers.tick(WATCH_INTERVAL_MS)
    await flush()
  }

  return { watch, phases, read, assess, next }
}

test('only new evidence counts; stops reading after one alert', async (t) => {
  const { watch, next, phases, read, assess } = setup(t, text('ready'))

  assert.equal(watch.start(1, 'ready'), true)
  assert.equal(watch.start(2, 'ready'), false)
  await flush()
  await next(text('ready'))
  assert.deepEqual(phases, ['watching'])
  await next(text('ready', 'ready'))
  assert.deepEqual(phases, ['watching', 'found'])
  await next(text('ready'))
  assert.equal(read.mock.callCount(), 3)
  assert.equal(assess.mock.callCount(), 0)
})

test('only one request to resolve uncertainty, even when every reading differs', async (t) => {
  const { watch, next, assess } = setup(t, text('begin'))

  watch.start(1, 'ready')
  await flush()
  await next(text('maybe'))
  await next(text('something else'))
  await next(text('longer'))
  assert.equal(assess.mock.callCount(), 1)
})

test('a lost window is not evidence and a replaced window ends the watch', async (t) => {
  const { watch, next, phases } = setup(t, text('pending'))

  watch.start(1, 'ready')
  await flush()
  await next({ kind: 'unavailable' })
  await next(text('ready'))
  await next({ kind: 'closed' })
  assert.deepEqual(phases, ['watching', 'unavailable', 'watching', 'closed'])
})

test('pause cancels the read and the original deadline still applies', async (t) => {
  const { watch, next, phases, read } = setup(t, text('pending'))

  watch.start(1, 'ready')
  watch.pause()
  await flush()
  await next(text('ready'))
  assert.equal(read.mock.callCount(), 1)
  t.mock.timers.tick(WATCH_HOUR_MS)
  watch.resume()
  assert.deepEqual(phases, ['watching', 'paused', 'expired'])
})

test('sleep between starting the reading and receiving its data never alerts later', async (t) => {
  const { watch, phases, read } = setup(t, text('pending'))

  watch.start(1, 'ready')
  watch.sleep()
  await flush()
  assert.equal(watch.active(), false)
  assert.deepEqual(phases, ['watching', 'sleep'])
  assert.equal(read.mock.calls[0]?.arguments[1]?.aborted, true)
})
