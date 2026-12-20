// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { MAX_MISSES, watchSpend } from './auto-watch'

import type { Adapter, Target } from './adapter'
import type { RecordPlan, Step } from './contract'

const step: Step = {
  destination: 'c',
  prompt: 'Fix',
  result: false,
  label: 'capy',
  status: 'running',
  remote: { id: 'thread_1', status: 'running' },
}
const plan = (over: Partial<RecordPlan> = {}): RecordPlan => ({
  id: 'p',
  revision: 'r',
  sessionId: 's',
  botId: 'b',
  project: 'x',
  state: 'active',
  steps: [step],
  createdAt: new Date(0).toISOString(),
  versions: ['v'],
  approvedAt: 0,
  sentByRule: true,
  caps: [10],
  ...over,
})

function fake(spent: number | undefined) {
  const stops: string[] = []
  const adapter: Adapter = {
    validate() {},
    verify: async () => '',
    launch: async () => ({ id: 'x', status: 'running' }),
    status: async (_, __, remote) => remote,
    spend: async () => spent,
    async stop(_, __, remote) {
      stops.push(remote.id)

      return { ...remote, status: 'stopped' }
    },
  }

  return { adapter, stops }
}
const capy: Target = { provider: 'capy', project: 'x' }

describe('spend watch', () => {
  test('under the cap only records the spend', async () => {
    const { adapter, stops } = fake(4)
    const next = await watchSpend(adapter, capy, 't', plan(), 0, step, step)

    expect(next).toMatchObject({ status: 'running', spend: 4, spendMisses: 0 })
    expect(stops).toEqual([])
  })
  test('past the cap interrupts by itself and says why', async () => {
    const { adapter, stops } = fake(10.5)
    const next = await watchSpend(adapter, capy, 't', plan(), 0, step, step)

    expect(stops).toEqual(['thread_1'])
    expect(next).toMatchObject({ status: 'stopped', errorCode: 'spend_limit', spend: 10.5 })
  })
  test('the reason outlives the next status read', async () => {
    const { adapter } = fake(1)
    const before = { ...step, status: 'stopped' as const, errorCode: 'spend_limit' as const }
    const read = { ...before, errorCode: undefined, error: undefined }
    const next = await watchSpend(adapter, capy, 't', plan(), 0, before, read)

    expect(next.errorCode).toBe('spend_limit')
    expect(next.error).toBeTruthy()
  })
  test('a spend that cannot be read interrupts after a few reads', async () => {
    const { adapter, stops } = fake(undefined)
    let current = step

    for (let i = 1; i < MAX_MISSES; i++) {
      current = await watchSpend(adapter, capy, 't', plan(), 0, current, current)
      expect(current.spendMisses).toBe(i)
    }
    current = await watchSpend(adapter, capy, 't', plan(), 0, current, current)
    expect(stops).toEqual(['thread_1'])
    expect(current.errorCode).toBe('spend_unread')
  })
  test('a service without a spend reader is left alone', async () => {
    const { adapter, stops } = fake(999)
    const room: Target = { provider: 'cloudroom', project: 'w' }

    expect(await watchSpend(adapter, room, 't', plan(), 0, step, step)).toBe(step)
    expect(stops).toEqual([])
  })
  test('plans confirmed on the card and Devin are left alone', async () => {
    const { adapter, stops } = fake(999)

    await watchSpend(adapter, capy, 't', plan({ sentByRule: undefined }), 0, step, step)
    await watchSpend(
      adapter,
      { provider: 'devin', project: 'o/r', acuLimit: 1 },
      't',
      plan(),
      0,
      step,
      step,
    )
    expect(stops).toEqual([])
  })
})
