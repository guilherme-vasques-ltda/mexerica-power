import { beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { cliTokenDenied } from '@/lib/identity/cli-token-access'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useTriggerExecutor } from '@/lib/test/doubles/trigger-executor'

// Every way a Bot reaches automations (MEP-713): its conversation token, its
// agent token or a task's run all count as a Bot; none fires or arms one.
const OWNER = new ObjectId().toHexString()
const TEAM = new ObjectId().toHexString()
const triggerId = new ObjectId()
let stored: Record<string, unknown> = {}
const fired: unknown[] = []

useIdentity({ getTeamMembership: async () => ({ role: 'ADMINISTRATOR' }) })
useTriggerExecutor({
  fireTrigger: async (trigger) => {
    fired.push(trigger)

    return { status: 'queued', sessionId: 'task', fireId: 'manual', run: Promise.resolve() }
  },
})
useDb({
  db: () => ({
    collection: (name: string) => ({
      findOne: async () =>
        name === 'agent_triggers'
          ? stored
          : name === 'teams'
            ? {
                _id: new ObjectId(TEAM),
                ownerID: new ObjectId(OWNER),
                members: [{ userId: new ObjectId(OWNER), role: 'ADMINISTRATOR' }],
              }
            : name === 'agent_conversations'
              ? { userId: OWNER, teamId: TEAM }
              : null,
    }),
  }),
})

const { testFireTrigger } = await import('@/lib/agent/trigger-service/test-fire')
const { triggerActor } = await import('@/routes/agent-triggers/shared')
const { isAgentCaller } = await import('./trigger-guard')

const draft = () => ({
  _id: triggerId,
  userId: OWNER,
  teamId: TEAM,
  name: 'Rascunho',
  triggerType: 'cron',
  targetSessionId: 'task',
  messageTemplate: 'x',
  enabled: false,
  lifecycle: 'draft',
  createdAt: new Date(),
  updatedAt: new Date(),
})

const codeOf = (promise: Promise<unknown>) =>
  promise.then(
    () => 'ok',
    (error: { status?: number; code?: string }) => `${error.status} ${error.code}`,
  )

beforeEach(() => {
  fired.length = 0
  stored = draft()
})

describe('a Bot never fires an automation, not even its own draft', () => {
  test('a Bot’s test fire of its draft is refused and nothing runs', async () => {
    const bot = { userId: OWNER, teamId: TEAM, sessionId: 'bot-session' }

    expect(await codeOf(testFireTrigger(triggerId.toHexString(), bot))).toBe(
      '403 trigger_fire_needs_owner',
    )
    expect(fired).toEqual([])
  })

  test('the owner’s test fire still runs it', async () => {
    expect(
      await codeOf(testFireTrigger(triggerId.toHexString(), { userId: OWNER, teamId: TEAM })),
    ).toBe('ok')
    expect(fired).toHaveLength(1)
  })
})

describe('an agent token or a task’s run counts as a Bot too', () => {
  const context = (vars: Record<string, unknown>) => ({
    get: (key: string) => (key === 'userId' ? OWNER : vars[key]),
    req: { header: () => {} },
  })

  test('a task run, an agent token and a Bot token are Bots; the person’s own session and CLI token are not', async () => {
    for (const vars of [
      { agentRun: true },
      { cliToken: { kind: 'agent' } },
      { cliToken: { kind: 'personal', botSessionId: 'bot' } },
      { conversationAgent: { sessionId: 'bot' } },
    ])
      expect(isAgentCaller(await triggerActor(context(vars) as never, undefined))).toBe(true)
    for (const vars of [{}, { cliToken: { kind: 'personal' } }])
      expect(isAgentCaller(await triggerActor(context(vars) as never, undefined))).toBe(false)
  })
})

describe('importing Bots cannot be a Bot’s shortcut to switching routines on', () => {
  test('an agent token or a task run is refused the import, so only the owner confirms schedules', () => {
    for (const path of ['/agent/bot-imports/preview', '/agent/bot-imports/b1/apply']) {
      expect(cliTokenDenied({ kind: 'agent' }, 'POST', path)).not.toBeNull()
      expect(cliTokenDenied({ kind: 'run' }, 'POST', path)).not.toBeNull()
    }
  })
})
