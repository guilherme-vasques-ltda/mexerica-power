import { Sandbox } from '@insforge/instabox-sdk'
import { afterAll, afterEach, beforeEach, expect, spyOn, test } from 'bun:test'

import { config } from '@/config'
import * as identity from '@/lib/identity/shared'
import { useAgentDeviceStore } from '@/lib/test/doubles/agent-devices-store'

// Two starts of the same paused Box that do not share a process (two replicas, or an old and a
// new process during a deploy): only the team's start lease, kept in the team document, is
// shared. Fictitious team and machine; the provider is a stand-in.
const teamId = '65f000000000000000000003'
let lease: { token: string; until: Date } | undefined
let state = 'paused'

const teams = () => ({
  findOne: () => Promise.resolve({ boxVcpuLimit: 2 }),
  updateOne: (filter: Record<string, unknown>, update: Record<string, Record<string, unknown>>) => {
    if (update.$set) {
      if (lease && lease.until > new Date()) return Promise.resolve({ matchedCount: 0 })
      lease = update.$set.boxStartLease as typeof lease

      return Promise.resolve({ matchedCount: 1 })
    }
    if (lease?.token === filter['boxStartLease.token']) lease = undefined

    return Promise.resolve({ matchedCount: 1 })
  },
})

// Spied, not mocked as a module: a module mock would stay for every file sharing the process.
const teamsSpy = spyOn(identity, 'teams').mockImplementation(teams as never)

useAgentDeviceStore({ teamOrderingVcpus: () => Promise.resolve(0) })

const { startWithinLimit } = await import('./box-instabox-limit')

afterAll(() => teamsSpy.mockRestore())

const saved = config.box.instabox
let list: ReturnType<typeof spyOn>
let starts = 0

beforeEach(() => {
  lease = undefined
  state = 'paused'
  starts = 0
  config.box.instabox = { apiKey: 'test' }
  list = spyOn(Sandbox, 'list').mockImplementation(() =>
    Promise.resolve([{ sandboxId: 'm_twice', state, machine: { spec: { vcpus: 2 } } }] as never),
  )
})

afterEach(() => {
  list.mockRestore()
  config.box.instabox = saved
})

// What the provider does on a resume: the machine runs once it answers.
const resume = async () => {
  starts += 1
  await new Promise((resolve) => setTimeout(resolve, 50))
  state = 'running'
}

test('two processes resuming the same Box take turns and count its vCPU once', async () => {
  // The team may run 2 vCPU and the Box has 2: counted twice, the second start would be refused.
  const results = await Promise.allSettled([
    startWithinLimit(teamId, { sandboxId: 'm_twice' }, resume),
    startWithinLimit(teamId, { sandboxId: 'm_twice' }, resume),
  ])

  expect(results.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled'])
  // The second resume reaches a running machine: the provider answers it with no new machine,
  // and the host command only starts a host that is not already running (AGENT_COMMAND).
  expect(starts).toBe(2)
  expect(lease).toBeUndefined()
})
