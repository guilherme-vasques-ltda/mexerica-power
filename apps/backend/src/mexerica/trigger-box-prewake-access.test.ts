import { afterAll, beforeEach, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useConversationChatRoute } from '@/lib/test/doubles/conversation-chat-route'
import { useIdentity } from '@/lib/test/doubles/identity'
import * as topicRoot from '@/mexerica/bot-topics/root'

import { nextFireAt, runPrewake, schedulePrewake, setPrewakeDeps } from './trigger-box-prewake'

import type { PrewakeQueue } from './trigger-box-prewake'
import type { StartAdmission } from '@/lib/agent/devices/box-start-admission'
import type { AgentConversation } from '@/lib/agent/db'
import type { AgentTrigger } from '@/lib/agent/trigger-db'

// The early wake asks the same questions the fire asks before it wakes anything: is the Task
// the Trigger's team's, is its owner still a member, and may the owner still use that computer
// and agent. Fictitious team, people and Box; nothing reaches a provider.
const id = new ObjectId('65f0000000000000000000bb')
const triggerId = id.toHexString()
const BOX_RUNTIME = 'local_owner_box-1'

let conversation: Partial<AgentConversation> | null
let member: boolean
/** What resolving the Task's computer answers now, as the fire would get it. */
let resolution: () => Promise<unknown>
let resolutions: string[]
let wakes: string[]
/** The check each wake carries down to the machine start. */
let admits: StartAdmission[]
let now: number

useAgentDb({
  getConversationBySessionId: () => Promise.resolve(conversation as AgentConversation | null),
})
useIdentity({
  getTeamMembership: () => Promise.resolve(member ? ({ role: 'member' } as never) : null),
})
useConversationChatRoute({
  resolveConversationChatRuntime: (teamId: string | undefined) => {
    resolutions.push(String(teamId))

    return resolution() as never
  },
})

const offline = () =>
  Promise.reject(
    new AppError(409, 'runtime_offline', 'The computer running this agent is offline.', {
      runtimeId: BOX_RUNTIME,
    }),
  )

const trigger = {
  _id: id,
  teamId: 'team-a',
  name: 'Resumo da manhã',
  triggerType: 'cron',
  cronExpression: '0 8 * * *',
  enabled: true,
  targetSessionId: 'task-1',
} as unknown as AgentTrigger

const fireAt = () =>
  nextFireAt({ triggerId, cronExpression: '0 8 * * *' }, new Date(now))!.toISOString()

beforeEach(() => {
  conversation = {
    sessionId: 'task-1',
    teamId: 'team-a',
    userId: 'owner',
    runtimeId: BOX_RUNTIME,
    agentRuntime: 'claude-code',
  } as Partial<AgentConversation>
  member = true
  resolution = offline
  resolutions = []
  wakes = []
  admits = []
  now = Date.parse('2026-12-21T07:58:00Z')
  setPrewakeDeps({
    boxes: () => true,
    trigger: () => Promise.resolve(trigger),
    onBox: (runtimeId) => Promise.resolve(runtimeId === BOX_RUNTIME),
    wake: (runtimeId, admit) => {
      wakes.push(String(runtimeId))
      admits.push(admit)

      return Promise.resolve(true)
    },
    now: () => now,
  })
})

afterAll(() => setPrewakeDeps())

test('a Task of the same team, whose owner may use its Box, wakes the Box the fire would use', async () => {
  expect(await runPrewake({ prewakeOf: triggerId, fireAt: fireAt() })).toBe('woken')
  expect(resolutions).toEqual(['team-a'])
  expect(wakes).toEqual([BOX_RUNTIME])
})

test('a Box already up is not woken', async () => {
  resolution = () => Promise.resolve({ runtime: 'claude-code', runtimeId: BOX_RUNTIME })
  expect(await runPrewake({ prewakeOf: triggerId, fireAt: fireAt() })).toBe('not-needed')
  expect(wakes).toEqual([])
})

test('refusals wake nothing, so no vCPU is taken', async () => {
  const refusals: [string, () => void][] = [
    [
      'Task moved to another team',
      () => {
        conversation = { ...conversation, teamId: 'team-b' }
      },
    ],
    [
      'Task deleted',
      () => {
        conversation = null
      },
    ],
    [
      'Task archived',
      () => {
        conversation = { ...conversation, archivedAt: new Date() }
      },
    ],
    [
      'owner left the team',
      () => {
        member = false
      },
    ],
    [
      'access to the computer revoked',
      () => {
        resolution = () =>
          Promise.reject(new AppError(404, 'runtime_gone', 'This agent is no longer available.'))
      },
    ],
    [
      'the agent was removed from the Box',
      () => {
        resolution = () =>
          Promise.reject(new AppError(410, 'runtime_gone', 'This agent is no longer available.'))
      },
    ],
  ]

  for (const [, refuse] of refusals) {
    refuse()
    expect(await runPrewake({ prewakeOf: triggerId, fireAt: fireAt() })).toBe('refused')
    conversation = {
      sessionId: 'task-1',
      teamId: 'team-a',
      userId: 'owner',
      runtimeId: BOX_RUNTIME,
      agentRuntime: 'claude-code',
    } as Partial<AgentConversation>
    member = true
    resolution = offline
  }
  expect(wakes).toEqual([])
})

test('a Task whose agent was never chosen is left to the fire, which chooses and stores it', async () => {
  conversation = { ...conversation, agentRuntime: undefined }
  expect(await runPrewake({ prewakeOf: triggerId, fireAt: fireAt() })).toBe('refused')
  expect(resolutions).toEqual([])
  expect(wakes).toEqual([])
})

test('nothing is scheduled for a Task the fire would refuse', async () => {
  const added: string[] = []
  const queue: PrewakeQueue = {
    add: (_name, _data, opts) => {
      added.push(opts.jobId)

      return Promise.resolve()
    },
    getDelayed: () => Promise.resolve([]),
  }

  now = Date.parse('2026-12-21T06:00:00Z')
  member = false
  expect(await schedulePrewake(queue, { triggerId })).toBeUndefined()
  member = true
  expect(await schedulePrewake(queue, { triggerId })).toBeDefined()
  expect(added).toHaveLength(1)
})

test('a Bot topic Task is refused as its fire would be, and an ordinary Task still wakes', async () => {
  // The topic's root is live, so only the turn's admission of a routine fire decides.
  const root = spyOn(topicRoot, 'resolveBotTopicRoot').mockResolvedValue({} as never)

  try {
    conversation = { ...conversation, botTopicOf: 'bot-1' }
    expect(await runPrewake({ prewakeOf: triggerId, fireAt: fireAt() })).toBe('refused')
    expect(resolutions).toEqual([])
    expect(wakes).toEqual([])
    conversation = { ...conversation, botTopicOf: undefined }
    expect(await runPrewake({ prewakeOf: triggerId, fireAt: fireAt() })).toBe('woken')
    expect(wakes).toEqual([BOX_RUNTIME])
  } finally {
    root.mockRestore()
  }
})

test('right before the Box starts, the wake reads the Task, its owner and access again', async () => {
  const slot = fireAt()

  expect(await runPrewake({ prewakeOf: triggerId, fireAt: slot })).toBe('woken')
  const [admit] = admits

  expect(await admit!()).toBe(true)
  member = false
  expect(await admit!()).toBe(false)
  member = true
  resolution = () =>
    Promise.reject(new AppError(404, 'runtime_gone', 'This agent is no longer available.'))
  expect(await admit!()).toBe(false)
  resolution = offline
  conversation = { ...conversation, archivedAt: new Date() }
  expect(await admit!()).toBe(false)
  conversation = { ...conversation, archivedAt: undefined }
  // Up again by then: nothing to start.
  resolution = () => Promise.resolve({ runtime: 'claude-code', runtimeId: BOX_RUNTIME })
  expect(await admit!()).toBe(false)
  resolution = offline
  // The slot passed while it waited.
  now = Date.parse(slot) + 60_000
  expect(await admit!()).toBe(false)
})
