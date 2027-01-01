// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { pauseFor } from './step-evidence.ts'
import { refusalCheck } from './step-retry.ts'
import { readWorkSteps } from './work-step.ts'

import type { Sight } from './window-view.ts'

const steps = readWorkSteps([{ action: 'click', role: 'AXButton', label: 'Open' }])!

/** A click refused because its button is not there, on a screen that shows `content`. */
function refusedOn(content: () => string, shows: (over?: AbortSignal) => Promise<boolean>) {
  const { signal } = new AbortController()
  const began = performance.now()
  const check = refusalCheck(steps, 0, signal, null)

  return check('target_changed', {
    place: null,
    look: async () => ({ content: content() }) as Sight,
    appears: async (_step, over) => shows(over),
  }).then((reason) => ({ reason, ms: performance.now() - began }))
}

test('a control that is not on a screen that stands still is given up soon, and no longer looked for', async () => {
  let stopped = false
  const { reason, ms } = await refusedOn(
    () => 'same',
    async (over) => {
      await pauseFor(6000, over!)
      stopped = over!.aborted

      return false
    },
  )

  assert.equal(reason, 'target_changed')
  assert.ok(ms > 1500 && ms < 3000, String(ms))
  await pauseFor(20, new AbortController().signal)
  assert.ok(stopped)
})

test('on a screen that still changes the control is waited for', async () => {
  const { reason, ms } = await refusedOn(
    () => String(performance.now()),
    async () => {
      await pauseFor(2200, new AbortController().signal)

      return true
    },
  )

  assert.equal(reason, null)
  assert.ok(ms > 2200, String(ms))
})
