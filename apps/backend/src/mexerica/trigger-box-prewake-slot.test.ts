import { afterAll, beforeEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useConversationChatRoute } from '@/lib/test/doubles/conversation-chat-route'
import { useIdentity } from '@/lib/test/doubles/identity'

import { nextFireAt, prepareBoxForFire, runPrewake, setPrewakeDeps } from './trigger-box-prewake'

import type { PrewakeQueue } from './trigger-box-prewake'
import type { StartAdmission } from '@/lib/agent/devices/box-start-admission'
import type { AgentConversation } from '@/lib/agent/db'
import type { AgentTrigger } from '@/lib/agent/trigger-db'

// The slot must still hold after the last read before the Box starts: a routine cancelled,
// paused, edited or moved while the start check was reading wakes nothing, on the early job and
// on the step beside the fire. Fictitious team and Box; nothing reaches a provider.
const id = new ObjectId('65f0000000000000000000cc')
const triggerId = id.toHexString()
const BOX_RUNTIME = 'local_owner_box-2'

const routine = {
  _id: id,
  teamId: 'team-a',
  name: 'Resumo da manhã',
  triggerType: 'cron',
  cronExpression: '0 8 * * *',
  enabled: true,
  targetSessionId: 'task-2',
  configRevision: 1,
} as unknown as AgentTrigger

let current: AgentTrigger | null
/** Runs while the start check reads where the fire would run, before its last read. */
let duringPlacement: () => void
let admits: StartAdmission[]
let now: number

useAgentDb({
  getConversationBySessionId: () =>
    Promise.resolve({
      sessionId: 'task-2',
      teamId: 'team-a',
      userId: 'owner',
      runtimeId: BOX_RUNTIME,
      agentRuntime: 'claude-code',
    } as AgentConversation),
})
useIdentity({ getTeamMembership: () => Promise.resolve({ role: 'member' } as never) })
useConversationChatRoute({
  resolveConversationChatRuntime: () => {
    duringPlacement()

    return Promise.reject(
      new AppError(409, 'runtime_offline', 'The computer running this agent is offline.', {
        runtimeId: BOX_RUNTIME,
      }),
    ) as never
  },
})

const queue: PrewakeQueue = { add: () => Promise.resolve(), getDelayed: () => Promise.resolve([]) }
const edits: [string, () => void][] = [
  [
    'cancelled',
    () => {
      current = null
    },
  ],
  [
    'disabled',
    () => {
      current = { ...routine, enabled: false, configRevision: 2 }
    },
  ],
  [
    'rescheduled',
    () => {
      current = { ...routine, cronExpression: '30 9 * * *', configRevision: 2 }
    },
  ],
  [
    'edited',
    () => {
      current = { ...routine, name: 'Outro nome', configRevision: 2 }
    },
  ],
]

beforeEach(() => {
  current = routine
  duringPlacement = () => undefined
  admits = []
  now = Date.parse('2026-12-21T07:58:00Z')
  setPrewakeDeps({
    boxes: () => true,
    trigger: () => Promise.resolve(current),
    onBox: (runtimeId) => Promise.resolve(runtimeId === BOX_RUNTIME),
    wake: (_runtimeId, admit) => {
      admits.push(admit)

      return Promise.resolve(true)
    },
    now: () => now,
  })
})

afterAll(() => setPrewakeDeps())

const slot = () =>
  nextFireAt({ triggerId, cronExpression: '0 8 * * *' }, new Date(now))!.toISOString()

test('the early job: a routine changed while the start check reads starts nothing', async () => {
  expect(await runPrewake({ prewakeOf: triggerId, fireAt: slot() })).toBe('woken')
  const [admit] = admits

  expect(await admit!()).toBe(true)
  for (const [, edit] of edits) {
    current = routine
    duringPlacement = edit
    expect(await admit!()).toBe(false)
  }
})

test('beside the fire: a routine changed since the fire read it wakes nothing', async () => {
  current = { ...routine, configRevision: 2 }
  await prepareBoxForFire(queue, routine)
  expect(admits).toEqual([])
})

test('beside the fire: a routine changed while the start check reads starts nothing', async () => {
  await prepareBoxForFire(queue, routine)
  const [admit] = admits

  expect(await admit!()).toBe(true)
  for (const [, edit] of edits) {
    current = routine
    duringPlacement = edit
    expect(await admit!()).toBe(false)
  }
})
