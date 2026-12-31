// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { keepTabs, otherTab, TAB_KEPT_MS } from './step-tab.ts'

test('only two numbers of the same helper tell two tabs apart', () => {
  const one = '100:0/helper:1:1'
  const address = '100:0/helper:1:2'
  const element = '100:0/helper:2:1'

  for (const exact of [false, true]) {
    assert.equal(otherTab(one, element, exact), true)
    assert.equal(otherTab(one, one, exact), false)
    assert.equal(otherTab(one, '100:0/another:2:2', exact), false)
    assert.equal(otherTab(one, '200:0/helper:2:2', exact), false)
    assert.equal(otherTab(one, undefined, exact), false)
    assert.equal(otherTab(undefined, one, exact), false)
  }
  // The same page on another address only counts where the address was shown and nothing done since.
  assert.equal(otherTab(one, address), false)
  assert.equal(otherTab(one, address, true), true)
})

function kept(platform: NodeJS.Platform = 'darwin') {
  let report: (value: { status: string }) => void = () => {}
  let session: (value: { state: string }) => void = () => {}
  const holds: boolean[] = []
  const drops: unknown[] = []
  const steps = keepTabs(
    {
      subscribe(listener: (value: never) => void) {
        report = listener as typeof report

        return () => true
      },
      drop: (stop?: object) => void drops.push(stop),
    },
    {
      subscribe(listener: (value: never) => void) {
        session = listener as typeof session

        return () => true
      },
    },
    (on) => void holds.push(on),
    platform,
  )

  return {
    steps,
    holds,
    drops,
    report: (status: string) => report({ status }),
    session: (state: string) => session({ state }),
  }
}

test('the helper is kept from the steps until a pause, a stop or the end of the session', () => {
  const r = kept()

  for (const status of ['running', 'done', 'failed']) r.report(status)
  assert.deepEqual(r.holds, [true, true, true])
  r.session('idle')
  r.session('paused_human')
  r.report('paused')
  r.report('running')
  r.report('stopped')
  r.session('stopped')
  assert.deepEqual(r.holds.slice(3), [false, false, true, false, false])
  r.report('running')
  r.steps.drop({ turnId: 'turn' })
  assert.deepEqual(r.holds.slice(8), [true, false])
  assert.deepEqual(r.drops, [{ turnId: 'turn' }])
})

test('with nothing new the helper is let go after a while', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const r = kept()

  r.report('running')
  t.mock.timers.tick(TAB_KEPT_MS - 1)
  r.report('done')
  t.mock.timers.tick(TAB_KEPT_MS - 1)
  assert.deepEqual(r.holds, [true, true])
  t.mock.timers.tick(1)
  assert.deepEqual(r.holds, [true, true, false])
})

test('there is no tab to number outside the Mac', () => {
  const r = kept('win32')

  r.report('running')
  assert.deepEqual(r.holds, [])
})
