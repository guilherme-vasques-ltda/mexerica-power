import assert from 'node:assert/strict'
import test from 'node:test'

import {
  BOX_RESTART_TIMEOUT_MS,
  boxRestartEnded,
  boxRestartStep,
} from '../../views/settings/boxRestartPresentation.ts'

import { BOX_WAKE_FAILED_MS, BOX_WAKE_SLOW_MS, boxWakeLabel, boxWakePhase } from './box-wake-phase.ts'

import type { AgentDevice } from '../../api/device-types'

test('waking a Box goes from waking to slow at 15 s and to failed at 2 min', () => {
  assert.equal(BOX_WAKE_SLOW_MS, 15_000)
  assert.equal(BOX_WAKE_FAILED_MS, 120_000)
  assert.equal(boxWakePhase('resume', 0), 'waking')
  assert.equal(boxWakePhase('resume', 14_900), 'waking')
  assert.equal(boxWakePhase('resume', 15_000), 'slow')
  assert.equal(boxWakePhase('resume', 119_900), 'slow')
  assert.equal(boxWakePhase('resume', 120_000), 'failed')
})

test('an update is slow after 15 s but never failed here, since it may take longer', () => {
  assert.equal(boxWakePhase('update', 14_900), 'waking')
  assert.equal(boxWakePhase('update', 15_000), 'slow')
  assert.equal(boxWakePhase('update', 4 * 60_000), 'slow')
})

test('each step has its own words, and none of them says offline', () => {
  const labels = [
    boxWakeLabel('resume', 'waking'),
    boxWakeLabel('resume', 'slow'),
    boxWakeLabel('resume', 'failed'),
    boxWakeLabel('update', 'waking'),
    boxWakeLabel('update', 'slow'),
  ]

  assert.deepEqual(labels, [
    'Resuming…',
    'Taking longer than usual…',
    'Could not wake it up',
    'Updating, restarting…',
    'Taking longer than usual…',
  ])
  for (const label of labels) assert.doesNotMatch(label, /offline/i)
})

test('a resume shown as failed at 2 min is still followed, and shown back if the host joins late', () => {
  const device = (online: boolean): AgentDevice => ({
    deviceId: 'box-1',
    label: 'Build box',
    platform: 'linux',
    online,
    box: { provider: 'instabox', sandboxId: 'sb', state: 'running' },
  })
  const resume = { kind: 'resume' as const, startedAt: 0 }

  assert.equal(boxWakePhase('resume', 150_000), 'failed')
  assert.equal(boxRestartStep(resume, device(false), 150_000).outcome, 'restarting')
  assert.equal(boxRestartStep(resume, device(true), 150_000).outcome, 'back')
  assert.equal(
    boxRestartStep(resume, device(false), BOX_RESTART_TIMEOUT_MS + 1).outcome,
    'timeout',
  )
  assert.equal(boxRestartEnded('resume', 'back', 'Build box'), null)
})
