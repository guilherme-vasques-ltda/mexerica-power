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
  const state = (next: string, sessionId = 'one') =>
    publish({ state: next, sessionId } as SessionSnapshot)
  const calls: string[] = []
  const hook = (name: string) => {
    const answers: { resolve: () => void; reject: (error: Error) => void }[] = []
    const reports: ((stopped: boolean) => void)[] = []
    const off = halt.onHalt({
      stop: (report) => {
        reports.push(report)
        calls.push(name + ' stop')

        return new Promise<void>((resolve, reject) => {
          answers.push({ resolve, reject })
        })
      },
      go: () => {
        calls.push(name + ' go')
      },
      end: () => {
        calls.push(name + ' end')
      },
    })

    return { answers, reports, off }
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
  const seen: string[] = []

  r.halt.onHaltChange(() => seen.push(r.halt.halt()))
  r.state('paused_human')
  assert.equal(r.halt.halt(), 'stopped')
  r.state('idle')
  r.state('paused_human')
  r.state('stopped')
  assert.deepEqual(seen, ['stopped', 'running', 'stopped', 'running'], 'each change is told once')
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
  r.state('idle')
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

  const b = silent.hook('b')

  silent.state('paused_human')
  await new Promise<void>((resolve) => setTimeout(resolve, 30))
  assert.equal(silent.halt.halt(), 'unconfirmed')
  silent.state('idle')
  assert.deepEqual(silent.calls, ['b stop'], 'Continue waits for the stop, however late')
  silent.state('paused_human')
  assert.deepEqual(silent.calls, ['b stop'], 'and a new pause does not ask on top of it')
  assert.equal(silent.halt.halt(), 'unconfirmed')
  b.answers[0].resolve()
  await tick()
  assert.equal(silent.halt.halt(), 'stopped', 'a late answer still counts')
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

test('an executor that leaves during a pause no longer holds it back, and that is told', async () => {
  const r = rig()
  const a = r.hook('a')
  const seen: string[] = []

  r.state('paused_human')
  r.halt.onHaltChange(() => seen.push(r.halt.halt()))
  assert.equal(r.halt.halt(), 'stopping')
  a.off()
  assert.deepEqual(seen, ['stopped'])
  a.answers[0].resolve()
  await tick()
  assert.deepEqual(seen, ['stopped'])
})

test('what an executor finds later in the pause is told, and only in that pause', async () => {
  const r = rig()
  const a = r.hook('a')
  const seen: string[] = []

  r.state('paused_human')
  r.halt.onHaltChange(() => seen.push(r.halt.halt()))
  a.reports[0](true)
  assert.equal(r.halt.halt(), 'stopping', 'the stop itself answers first')
  a.answers[0].resolve()
  await tick()
  a.reports[0](false)
  a.reports[0](true)
  assert.deepEqual(seen, ['stopped', 'unconfirmed', 'stopped'])
  assert.deepEqual(r.calls, ['a stop'], 'nothing is asked again nor let go')
  r.state('idle')
  a.reports[0](false)
  assert.equal(r.halt.halt(), 'running')
  r.state('paused_human')
  a.answers[1].resolve()
  await tick()
  a.reports[0](false)
  assert.equal(r.halt.halt(), 'stopped', 'an older pause says nothing about this one')
  r.state('stopped')
  a.reports[1](false)
  assert.equal(r.halt.halt(), 'running')
})

test('only Continue lets a paused executor go: pointing keeps it stopped', async () => {
  const r = rig()
  const a = r.hook('a')

  r.state('paused_human')
  a.answers[0].resolve()
  await tick()
  for (const state of ['pointing', 'confirming_crop', 'pointing', 'paused_human', 'error']) {
    r.state(state)
    assert.equal(r.halt.halt(), 'stopped', state)
  }
  assert.deepEqual(r.calls, ['a stop'])
  r.state('idle')
  assert.deepEqual(r.calls, ['a stop', 'a go'])
})

test('the end of the session drops the work, paused or not, and never lets it go', async () => {
  for (const paused of [false, true]) {
    const r = rig()
    const a = r.hook('a')
    const before = paused ? ['a stop'] : []

    r.state('idle')
    if (paused) {
      r.state('paused_human')
      a.answers[0].resolve()
      await tick()
    }
    r.state('stopped')
    r.state('stopped')
    r.halt.dispose()
    await tick()
    assert.deepEqual(r.calls, [...before, 'a end'])
    assert.equal(r.halt.halt(), 'running')
  }
})

test('the end does not wait for a stop in course, whose answer is not taken by the next session', async () => {
  const r = rig()
  const a = r.hook('a')

  r.state('paused_human')
  r.state('stopped')
  assert.deepEqual(r.calls, ['a stop', 'a end'])
  r.state('idle', 'two')
  r.state('paused_human', 'two')
  assert.deepEqual(r.calls, ['a stop', 'a end', 'a stop'])
  a.answers[0].resolve()
  await tick()
  assert.equal(r.halt.halt(), 'stopping')
  a.answers[1].resolve()
  await tick()
  assert.equal(r.halt.halt(), 'stopped')
})

test('another session in place of a paused one is not a Continue', async () => {
  const r = rig()
  const a = r.hook('a')

  r.state('paused_human')
  a.answers[0].resolve()
  await tick()
  r.state('idle', 'two')
  assert.deepEqual(r.calls, ['a stop', 'a end'])
})

test('closing the app drops the work, stopped, stopping or running', async () => {
  for (const at of ['running', 'stopping', 'stopped']) {
    const r = rig()
    const a = r.hook('a')

    r.state('idle')
    if (at !== 'running') r.state('paused_human')
    if (at === 'stopped') a.answers[0].resolve()
    await tick()
    r.halt.dispose()
    a.answers[0]?.resolve()
    await tick()
    assert.deepEqual(r.calls, at === 'running' ? ['a end'] : ['a stop', 'a end'], at)
  }
})

test('a listener or an executor that throws does not turn the pause off', async (t) => {
  t.mock.method(console, 'warn', () => {})
  const r = rig()
  const calls: string[] = []
  let changes = 0

  r.halt.onHaltChange(() => {
    throw new Error('the bar is gone')
  })
  r.halt.onHaltChange(() => changes++)
  r.halt.onHalt({
    stop: () => {
      calls.push('stop')
      throw new Error('no connection')
    },
    go: () => {
      calls.push('go')
      throw new Error('no connection')
    },
    end: () => {
      calls.push('end')
      throw new Error('no connection')
    },
  })
  const a = r.hook('a')

  for (const _ of [1, 2]) {
    r.state('paused_human')
    a.answers.at(-1)!.resolve()
    await tick()
    assert.equal(r.halt.halt(), 'unconfirmed')
    r.state('idle')
  }
  r.state('stopped')
  assert.deepEqual(calls, ['stop', 'go', 'stop', 'go', 'end'])
  assert.deepEqual(r.calls, ['a stop', 'a go', 'a stop', 'a go', 'a end'])
  assert.ok(changes > 0)
})
