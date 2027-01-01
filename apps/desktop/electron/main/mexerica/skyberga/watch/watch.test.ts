// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { createWatch, WATCH_HOUR_MS, WATCH_INTERVAL_MS } from './watch.ts'

import type { WatchPhase } from '../../../../../../../packages/skyberga/src/watch.ts'
import type { WatchRead } from './watch.ts'
import type { TestContext } from 'node:test'

const text = (...lines: string[]): Extract<WatchRead, { kind: 'text' }> => ({
  kind: 'text',
  lines,
  place: 'document',
})
const flush = () => new Promise<void>((resolve) => setImmediate(resolve))

function setup(t: TestContext, first: WatchRead) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 })
  let answer = first
  let offset = 0
  const phases: WatchPhase[] = []
  const read = t.mock.fn(async (_target: number, _signal: AbortSignal) => answer)
  const assess = t.mock.fn(async () => false)
  const watch = createWatch({
    read,
    match: (condition, fresh) => (fresh.includes(condition) ? 'found' : 'uncertain'),
    assess,
    changed: (state) => phases.push(state?.phase ?? 'stopped'),
    now: () => Date.now() + offset,
    monotonic: Date.now,
  })
  const next = async (reply: WatchRead) => {
    answer = reply
    t.mock.timers.tick(WATCH_INTERVAL_MS)
    await flush()
  }

  return {
    watch,
    phases,
    read,
    assess,
    next,
    jump: (ms: number) => {
      offset += ms
    },
  }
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

test('an unindexed line may match locally but can never be sent for assessment', async (t) => {
  const { watch, next, assess, phases } = setup(t, text('begin'))

  watch.start(1, 'ready')
  await flush()
  await next({ ...text('maybe'), localOnly: ['maybe'] })
  await next({ ...text('ready'), localOnly: ['ready'] })
  assert.equal(assess.mock.callCount(), 0)
  assert.deepEqual(phases, ['watching', 'found'])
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

test('system sleep cancels the current read and requires an explicit restart of reading', async (t) => {
  const { watch, phases, read } = setup(t, text('pending'))

  watch.start(1, 'ready')
  watch.sleep()
  await flush()
  assert.equal(watch.active(), true)
  assert.deepEqual(phases, ['watching', 'sleep'])
  assert.equal(read.mock.calls[0]?.arguments[1]?.aborted, true)
  watch.resume()
  assert.deepEqual(phases, ['watching', 'sleep'])
})

test('a wall clock jump pauses before the next read and discards the old baseline', async (t) => {
  const { watch, phases, read, assess, next, jump } = setup(t, text('pending'))

  watch.start(1, 'ready')
  await flush()
  jump(60_000)
  await next(text('ready'))
  assert.deepEqual(phases, ['watching', 'sleep'])
  assert.equal(read.mock.callCount(), 1)
  watch.resumeAfterSleep()
  await flush()
  await next(text('ready'))
  assert.deepEqual(phases, ['watching', 'sleep', 'watching'])
  await next(text('still working'))
  assert.equal(assess.mock.callCount(), 0)
  await next(text('ready'))
  assert.deepEqual(phases, ['watching', 'sleep', 'watching', 'found'])
})

test('both clocks can advance during a pending read without producing a stale alert', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 })
  let clockOffset = 0
  let ready: ((reply: WatchRead) => void) | undefined
  const pending = new Promise<WatchRead>((resolve) => {
    ready = resolve
  })
  let reading = 0
  const phases: WatchPhase[] = []

  const watch = createWatch({
    read: async () => (++reading === 1 ? text('pending') : pending),
    match: () => 'found',
    changed: (state) => phases.push(state?.phase ?? 'stopped'),
    now: () => Date.now() + clockOffset,
    monotonic: () => Date.now() + clockOffset,
  })

  watch.start(1, 'ready')
  await flush()
  t.mock.timers.tick(WATCH_INTERVAL_MS)
  clockOffset += 60_000
  ready?.(text('ready'))
  await flush()
  assert.deepEqual(phases, ['watching', 'sleep'])
})

test('an in-flight assessment cannot send after both clocks jump', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 })
  let clockOffset = 0
  let open: (() => void) | undefined
  const pending = new Promise<void>((resolve) => {
    open = resolve
  })
  let reading = 0
  let attempted = false
  let sent = false
  const phases: WatchPhase[] = []
  const clock = () => Date.now() + clockOffset
  const watch = createWatch({
    read: async () => text(++reading === 1 ? 'pending' : 'uncertain'),
    match: () => 'uncertain',
    async assess(_, _lines, _place, _signal, valid) {
      attempted = true
      await pending
      sent = valid()

      return sent
    },
    changed: (state) => phases.push(state?.phase ?? 'stopped'),
    now: clock,
    monotonic: clock,
  })

  watch.start(1, 'ready')
  await flush()
  t.mock.timers.tick(WATCH_INTERVAL_MS)
  await flush()
  assert.equal(attempted, true)
  clockOffset += 60_000
  open?.()
  await flush()
  assert.equal(sent, false)
  assert.deepEqual(phases, ['watching', 'sleep'])
})

test('a new value is not exported when a secret label was already in the window', async (t) => {
  const { watch, next, assess } = setup(t, {
    kind: 'text',
    place: 'rede',
    lines: ['Rede: Casa', 'Senha do Wi-Fi'],
    secret: true,
  })

  watch.start(1, 'rede configurada')
  await flush()
  await next({
    kind: 'text',
    place: 'rede',
    lines: ['Rede: Casa', 'Senha do Wi-Fi', 'girassol22'],
    secret: true,
  })
  await next({ kind: 'text', place: 'rede', lines: ['Rede: Casa', 'girassol22'] })
  assert.equal(assess.mock.callCount(), 0)
})

test('another conversation cannot supply text, even when it stays in the same window', async (t) => {
  const { watch, next, assess, phases } = setup(t, {
    kind: 'text',
    place: 'ana',
    lines: ['Sua encomenda está em trânsito'],
  })

  watch.start(1, 'Ana respondeu')
  await flush()
  await next({ kind: 'text', place: 'bruno', lines: ['Primeira mensagem'] })
  await next({ kind: 'text', place: 'bruno', lines: ['Primeira mensagem', 'Mais uma'] })
  assert.equal(assess.mock.callCount(), 0)
  assert.deepEqual(phases, ['watching', 'unavailable'])
})

test('a gap in the admitted reading does not export the replacement conversation', async (t) => {
  const { watch, next, assess } = setup(t, text('Encomenda em trânsito'))

  watch.start(1, 'Ana respondeu')
  await flush()
  await next({ kind: 'unavailable' })
  await next(text('Clínica: seu exame ficou pronto'))
  await next(text('Clínica: o resultado deu alterado'))
  assert.equal(assess.mock.callCount(), 0)
})

test('a replaced pane is not exported even if the sidebar and the title stay', async (t) => {
  const contacts = Array.from({ length: 12 }, (_, i) => `Contato ${i + 1}`)
  const { watch, next, assess } = setup(
    t,
    text('Ana', 'Linha 1', 'Linha 2', 'Linha 3', ...contacts),
  )

  watch.start(1, 'Ana respondeu')
  await flush()
  await next(text('Bruno', 'Nova linha 1', 'Nova linha 2', ...contacts))
  await next(text('Bruno', 'Nova linha 1', 'Nova linha 2', 'Nova linha 3', ...contacts))
  assert.equal(assess.mock.callCount(), 0)
})
