import { describe, expect, test } from 'bun:test'

import { BATCH_START_MS, runActionBatch } from '../src/background/action-batch'

import type { StepReport } from '../src/background/action-batch'
import type { BatchAction } from '../src/shared/protocol'

const click: BatchAction = { kind: 'click', target: { ref: 'e1' } }
const never = () => false
const samePage = async () => false

const run = (
  results: Omit<StepReport, 'index'>[],
  rest: Partial<Parameters<typeof runActionBatch>[0]> = {},
) => {
  const ran: BatchAction[] = []

  return runActionBatch({
    actions: results.map(() => click),
    step: async (action) => {
      ran.push(action)

      return results[ran.length - 1]!
    },
    stopped: never,
    newPage: samePage,
    receivedAt: 0,
    now: () => 0,
    ...rest,
  }).then((report) => ({ report, ran: ran.length }))
}

describe('a batch of browser steps', () => {
  test('an uncertain step ends it and is told apart from a failure', async () => {
    const { report, ran } = await run([
      { status: 'changed' },
      { status: 'uncertain', error: 'x' },
      { status: 'changed' },
    ])

    expect(report.status).toBe('uncertain')
    expect(report.steps).toEqual([
      { index: 0, status: 'changed' },
      { index: 1, status: 'uncertain', error: 'x' },
    ])
    expect(ran).toBe(2)
  })

  test('each step comes back with the id it was given', async () => {
    const report = await runActionBatch({
      actions: [{ ...click, id: 'send-form' }, click],
      step: async () => ({ status: 'confirmed' }),
      stopped: never,
      newPage: samePage,
      receivedAt: 0,
      now: () => 0,
    })

    expect(report.steps).toEqual([
      { index: 0, id: 'send-form', status: 'confirmed' },
      { index: 1, status: 'confirmed' },
    ])
  })

  test('no step starts too late for its answer to arrive', async () => {
    const { report, ran } = await run([{ status: 'changed' }], { now: () => BATCH_START_MS + 1 })

    expect(report).toEqual({ status: 'stopped', reason: 'time', steps: [] })
    expect(ran).toBe(0)
  })

  test('opening an address goes on from any page, a target does not', async () => {
    const open: BatchAction = { kind: 'navigate', url: 'https://example.com' }
    const step = async () => ({ status: 'changed' as const })
    const args = { step, stopped: never, newPage: async () => true, receivedAt: 0, now: () => 0 }

    expect((await runActionBatch({ ...args, actions: [open, open] })).status).toBe('done')
    expect(await runActionBatch({ ...args, actions: [open, click] })).toEqual({
      status: 'stopped',
      reason: 'new_page',
      steps: [{ index: 0, status: 'changed' }],
    })
  })
})
