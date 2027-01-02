import { describe, expect, test } from 'bun:test'

import { runCloudSalePass, startCloudSaleWorker } from './worker'

import type { CloudSaleWorkerDeps } from './worker'
import type { CloudSaleSimulator } from '../cloud-sale-simulator/types'
import type { SalePorts } from '../cloud-checkout/ports'

const base = (overrides: Partial<CloudSaleWorkerDeps> = {}): CloudSaleWorkerDeps => ({
  claim: async () => true,
  now: () => new Date(0),
  isShuttingDown: () => false,
  tasks: [],
  report: () => {},
  ...overrides,
})

describe('cloud sale worker', () => {
  test('a shared claim lets only one replica run its Mongo passes', async () => {
    let claimed = false
    let passes = 0
    const tasks = [
      async () => {
        passes += 1
      },
    ]
    const claim = async () => {
      if (claimed) return false
      claimed = true

      return true
    }
    const deps = base({ claim, tasks })

    await Promise.all([runCloudSalePass(deps), runCloudSalePass(deps)])

    expect(passes).toBe(1)
  })

  test('a failed pass is reported and does not suppress later recovery passes', async () => {
    const errors: unknown[] = []
    const completed: string[] = []

    await runCloudSalePass(
      base({
        tasks: [
          async () => {
            throw new Error('checkout pass failed')
          },
          async () => {
            completed.push('renewal')
          },
        ],
        report: (error) => {
          errors.push(error)
        },
      }),
    )

    expect(errors).toHaveLength(1)
    expect(completed).toEqual(['renewal'])
  })

  test('shutdown waits for the current pass and prevents another one', async () => {
    let release!: () => void
    let started!: () => void
    const began = new Promise<void>((resolve) => {
      started = resolve
    })
    const waiting = new Promise<void>((resolve) => {
      release = resolve
    })
    const ports = {} as SalePorts
    const simulator = {} as CloudSaleSimulator
    const stop = startCloudSaleWorker(ports, simulator, {
      claim: async () => true,
      tasks: [
        async () => {
          started()
          await waiting
        },
      ],
      isShuttingDown: () => false,
    })

    await began
    let stopped = false
    const finishing = stop().then(() => {
      stopped = true
    })

    await Promise.resolve()
    expect(stopped).toBe(false)
    release()
    await finishing
    expect(stopped).toBe(true)
  })
})
