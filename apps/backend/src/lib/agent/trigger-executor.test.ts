// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Every fire delivers into the Trigger's bound conversation. A row stored
// without a Task has nowhere to go and is paused.
import '@/routes/agent'

import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useCredentialOptions } from '@/lib/test/doubles/credential-options'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useTriggerRunExecute } from '@/lib/test/doubles/trigger-run-execute'
import * as webLock from '@/mexerica/chrome-extension/web-lock'
import { TriggerTimedOut } from '@/mexerica/trigger-timeout'

import type { AgentCredentialAccess } from './db'
import type { AgentTrigger } from './trigger-db'
import type { TriggerRunParams } from '@/routes/agent'
import type { AgentCredentialOptions } from '@/routes/agent/types'

const options = {
  awsRoles: [],
  gcpServiceAccounts: [],
  linodeAccounts: [],
  hetznerAccounts: [],
  tencentAccounts: [],
  aliyunAccounts: [],
  volcengineAccounts: [],
  huaweiAccounts: [],
  azureAccounts: [],
  onpremClusters: [],
  betterStackIntegrations: [],
  uptimeKumaInstances: [],
  linearWorkspaces: [],
  jiraSites: [],
  asanaAccounts: [],
  sentryAccounts: [],
  tailscaleClients: [],
  zeaburProviders: [],
  vantaIntegrations: [],
  secureframeIntegrations: [],
  resendIntegrations: [],
  githubInstallations: [],
  gitlabBindings: [],
  grafanaInstances: [],
  sonarqubeIntegrations: [],
  notionIntegrations: [{ integrationId: 'notion-late', workspaceName: 'Team' }],
  upstashAccounts: [],
  posthogIntegrations: [],
  plaudAccounts: [],
  cloudflareAccounts: [],
  instaboxAccounts: [],
  devices: [],
} as unknown as AgentCredentialOptions

const runs: TriggerRunParams[] = []
let heldTurn: Promise<void> | undefined
const anomalies: unknown[] = []
let conversation: {
  sessionId: string
  teamId: string
  userId: string
  archivedAt?: Date
  kind?: 'channel'
  agentSessionIds?: string[]
} | null = null
const channelPosts: { sessionId: string; messages: { id: string }[] }[] = []
const triggerWrites: { $set?: Record<string, unknown> }[] = []
let liveTrigger: Record<string, unknown> | null = null
let linkedSessions: string[] = []
let onHistoryRead: (() => void) | undefined

useAgentDb({
  appendConversationMessages: async (data) => {
    channelPosts.push(data)

    return true
  },
})
const history = [
  { messageId: 'prior', role: 'assistant', parts: [{ type: 'text', text: 'Prior finding' }] },
]

useDb({
  db: () => ({
    collection: (name: string) => ({
      updateOne: (_filter: unknown, update: { $set?: Record<string, unknown> }) => {
        if (name === 'agent_triggers') triggerWrites.push(update)

        return Promise.resolve({})
      },
      updateMany: () => Promise.resolve({}),
      findOneAndUpdate: (_filter: unknown, update: unknown) => {
        if (name === 'agent_triggers' && Array.isArray(update)) anomalies.push(update)

        return Promise.resolve(null)
      },
      findOne: (filter: { messageId?: string }) =>
        Promise.resolve(
          name === 'agent_conversations'
            ? conversation
            : name === 'agent_triggers'
              ? (liveTrigger ?? {})
              : name === 'agent_messages' &&
                  channelPosts.some((post) =>
                    post.messages.some((message) => message.id === filter.messageId),
                  )
                ? {}
                : null,
        ),
      // The turn reads its recent window: sorted newest first and limited. Its
      // fires, read by id, are not stored yet.
      distinct: () => Promise.resolve(linkedSessions),
      find: () => ({
        project: () => ({ toArray: async () => [] }),
        limit: () => ({ toArray: async () => [] }),
        toArray: () => Promise.resolve([]),
        sort: () => ({
          toArray: () => {
            onHistoryRead?.()

            return Promise.resolve(history)
          },
          limit: () => ({
            toArray: () => {
              onHistoryRead?.()

              return Promise.resolve([...history].reverse())
            },
          }),
        }),
      }),
    }),
  }),
})
useIdentity({ getTeamMembership: () => Promise.resolve({ role: 'ADMINISTRATOR' }) })
useCredentialOptions({ getAgentCredentialOptions: () => Promise.resolve(options) })
useTriggerRunExecute({
  executeAgentForTrigger: async (params) => {
    runs.push(params)
    await heldTurn
    if (params.triggerTimeoutSeconds === 30) throw new TriggerTimedOut()

    return { status: 'completed', finishReason: 'stop' }
  },
})

const { deliverToTargetSession, executeTrigger, fireTrigger } = await import('./trigger-executor')
const { startQueuedTurn } = await import('./queued-turn')
const { installQueuedTurnStarter } = await import('./session-released')

installQueuedTurnStarter(startQueuedTurn)

const PRINCIPAL_ID = new ObjectId().toHexString()

const legacyTrigger = {
  _id: new ObjectId(),
  userId: PRINCIPAL_ID,
  teamId: 'team-1',
  name: 'nightly',
  triggerType: 'cron',
  cronExpression: '0 3 * * *',
  messageTemplate: 'check the deploy',
  enabled: true,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  // Pinned when the Trigger was created, before Notion was connected.
  executionCredentialAccess: {
    notionIntegrationIds: [],
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedBy: PRINCIPAL_ID,
  } as unknown as AgentCredentialAccess,
} as AgentTrigger

describe('executeTrigger on a Trigger without a Task', () => {
  test('pauses it instead of opening a session', async () => {
    runs.length = 0

    await expect(
      executeTrigger(legacyTrigger, undefined, { runKind: 'scheduled' }),
    ).rejects.toMatchObject({ code: 'trigger_target_session_invalid' })
    expect(runs).toHaveLength(0)
  })
})

describe('executeTrigger on a row left by the removed database-alert feature', () => {
  test('refuses both the dedicated type and a cron row carrying the alert subdoc', async () => {
    runs.length = 0
    const retiredType = {
      ...legacyTrigger,
      triggerType: 'database-alert',
    } as unknown as AgentTrigger
    const cronWithAlert = {
      ...legacyTrigger,
      databaseAlert: { metric: 'queue-depth' },
    } as AgentTrigger

    for (const trigger of [retiredType, cronWithAlert]) {
      await expect(executeTrigger(trigger, undefined, { runKind: 'manual' })).rejects.toThrow(
        'retired database alert',
      )
    }
    expect(runs).toHaveLength(0)
  })
})

describe('a Trigger bound to an existing session', () => {
  const sessionId = 'bound-session'
  const bound = { ...legacyTrigger, targetSessionId: sessionId } as AgentTrigger
  const texts = (index: number) =>
    runs[index]?.messages.flatMap((message) =>
      message.role === 'user' ? message.parts.map((part) => (part as { text: string }).text) : [],
    )

  test('wakes the idle session as a resource event instead of opening a conversation', async () => {
    runs.length = 0
    conversation = { sessionId, userId: PRINCIPAL_ID, teamId: 'team-1' }
    try {
      expect(await executeTrigger(bound, undefined, { runKind: 'scheduled', fireId: 'f1' })).toBe(
        sessionId,
      )
    } finally {
      conversation = null
    }
    expect(runs).toHaveLength(1)
    expect(runs[0]?.sessionId).toBe(sessionId)
    // Carried on the turn so its usage is attributed to this fire; the bound
    // conversation's own metadata is never re-stamped.
    expect(runs[0]?.trigger).toEqual({
      id: bound._id!.toHexString(),
      kind: 'scheduled',
      fireId: 'f1',
    })
    expect(runs[0]?.source).toBe('agent.resource')
    expect(runs[0]?.messages[0]?.id).toBe('prior')
    expect(runs[0]?.messages.at(-1)?.metadata).toMatchObject({
      source: 'agent.resource',
      sender: { type: 'system', id: `trigger:${bound._id!.toHexString()}` },
    })
  })

  test.each(['scheduled', 'manual', 'event', 'webhook', 'place'] as const)(
    'a new %s fire carries a stable mark on delivery',
    async (runKind) => {
      conversation = { sessionId, userId: PRINCIPAL_ID, teamId: 'team-1' }
      const delivery = { runKind, fireId: `same-${runKind}-fire` }

      runs.length = 0

      await executeTrigger(bound, undefined, delivery)
      await executeTrigger(bound, undefined, delivery)
      const [first, second] = runs.map((run) => run.messages.at(-1)?.metadata)

      expect(first).toHaveProperty('startsQuestionChain', [expect.any(String)])
      expect(second).toHaveProperty(
        'startsQuestionChain',
        (first as { startsQuestionChain: string[] }).startsQuestionChain,
      )
    },
  )

  test('an event of Gmail or Google Calendar leaves its mark before the turn reads it', async () => {
    const mark = spyOn(webLock, 'markGoogleRead').mockResolvedValue()

    conversation = { sessionId, userId: PRINCIPAL_ID, teamId: 'team-1' }
    try {
      await executeTrigger(bound, undefined, { runKind: 'scheduled', fireId: 'f1' })
      expect(mark).not.toHaveBeenCalled()
      await executeTrigger({ ...bound, triggerType: 'composio' } as AgentTrigger, undefined, {
        runKind: 'manual',
        fireId: 'f2',
      })
      expect(mark.mock.calls).toEqual([[sessionId, 'google']])
    } finally {
      conversation = null
      mark.mockRestore()
    }
  })

  test('exposes webhook source, event, and deliveryId on trigger.* and webhook.* template fields', async () => {
    runs.length = 0
    conversation = { sessionId, userId: PRINCIPAL_ID, teamId: 'team-1' }
    const webhookTrigger = {
      ...bound,
      triggerType: 'webhook' as const,
      messageTemplate:
        '{{trigger.source}}|{{trigger.event}}|{{trigger.deliveryId}}|{{webhook.source}}|{{webhook.event}}|{{webhook.deliveryId}}|{{payload.action}}',
    }

    try {
      await executeTrigger(
        webhookTrigger,
        { action: 'opened' },
        {
          runKind: 'webhook',
          webhookSource: 'github',
          webhookEvent: 'pull_request',
          deliveryId: 'gh-deliv-42',
        },
      )
    } finally {
      conversation = null
    }

    expect(texts(0)).toEqual([
      'github|pull_request|gh-deliv-42|github|pull_request|gh-deliv-42|opened',
    ])
  })

  test('exposes deliveryIds on trigger.* and webhook.* for coalesced batches', async () => {
    runs.length = 0
    conversation = { sessionId, userId: PRINCIPAL_ID, teamId: 'team-1' }
    const webhookTrigger = {
      ...bound,
      triggerType: 'webhook' as const,
      messageTemplate: '{{trigger.deliveryIds}}|{{webhook.deliveryIds}}',
    }

    try {
      await executeTrigger(
        webhookTrigger,
        { coalesced: 2, deliveries: [{ a: 1 }, { a: 2 }], deliveryIds: ['d1', 'd2'] },
        { runKind: 'webhook', deliveryIds: ['d1', 'd2'] },
      )
    } finally {
      conversation = null
    }

    expect(texts(0)).toEqual(['["d1","d2"]|["d1","d2"]'])
  })

  test('runs fires that arrive during a turn once, after it, coalesced', async () => {
    runs.length = 0
    conversation = { sessionId, userId: PRINCIPAL_ID, teamId: 'team-1' }
    let finish!: () => void

    heldTurn = new Promise<void>((resolve) => {
      finish = resolve
    })
    try {
      const first = executeTrigger(bound, undefined, { runKind: 'scheduled', fireId: 'a' })

      for (let i = 0; i < 100 && runs.length === 0; i++)
        await new Promise((resolve) => setTimeout(resolve, 1))
      await executeTrigger(bound, undefined, { runKind: 'scheduled', fireId: 'b' })
      await executeTrigger(bound, undefined, { runKind: 'scheduled', fireId: 'c' })
      expect(runs).toHaveLength(1)
      heldTurn = undefined
      finish()
      await first
      for (let i = 0; i < 100 && runs.length < 2; i++)
        await new Promise((resolve) => setTimeout(resolve, 1))
      expect(runs).toHaveLength(2)
      expect(texts(1)).toEqual(['check the deploy'])
    } finally {
      heldTurn = undefined
      conversation = null
    }
  })

  test('distinct webhook alerts during a running turn are accepted at once and run next, in order', async () => {
    runs.length = 0
    conversation = { sessionId, userId: PRINCIPAL_ID, teamId: 'team-1' }
    const alert = { ...bound, messageTemplate: 'alert {{payload.status}}' }
    let finish!: () => void

    heldTurn = new Promise<void>((resolve) => {
      finish = resolve
    })
    try {
      // The first alert starts a turn that is still running.
      const started = await fireTrigger(alert, { status: 'firing' }, { runKind: 'webhook' })

      for (let i = 0; i < 100 && runs.length === 0; i++)
        await new Promise((resolve) => setTimeout(resolve, 1))
      // The next one waits in the queue, and the one after joins it there. Each is accepted
      // (fireTrigger resolves) while that turn still runs.
      const queued = await fireTrigger(alert, { status: 'resolved' }, { runKind: 'webhook' })
      const joined = await fireTrigger(alert, { status: 'firing again' }, { runKind: 'webhook' })

      expect(runs).toHaveLength(1)
      expect(texts(0)).toContain('alert firing')
      heldTurn = undefined
      finish()
      await started.run
      await Promise.all([queued.run, joined.run])
      for (let i = 0; i < 100 && runs.length < 2; i++)
        await new Promise((resolve) => setTimeout(resolve, 1))
      expect(runs).toHaveLength(2)
      expect(texts(1)).toEqual(['alert resolved', 'alert firing again'])
    } finally {
      heldTurn = undefined
      conversation = null
    }
  })

  test('a timed fire gets its own queued turn, records timeout, and releases the next fire', async () => {
    runs.length = 0
    anomalies.length = 0
    conversation = { sessionId, userId: PRINCIPAL_ID, teamId: 'team-1' }
    const alert = { ...bound, messageTemplate: '{{payload.status}}' }
    let finish!: () => void

    heldTurn = new Promise<void>((resolve) => {
      finish = resolve
    })
    try {
      const first = await fireTrigger(alert, { status: 'first' }, { runKind: 'webhook' })

      for (let i = 0; i < 100 && runs.length === 0; i++)
        await new Promise((resolve) => setTimeout(resolve, 1))
      await fireTrigger(
        { ...alert, timeoutSeconds: 30 },
        { status: 'limited' },
        { runKind: 'webhook' },
      )
      await fireTrigger(alert, { status: 'next' }, { runKind: 'webhook' })
      heldTurn = undefined
      finish()
      await first.run
      for (let i = 0; i < 100 && runs.length < 3; i++)
        await new Promise((resolve) => setTimeout(resolve, 1))
      expect(runs.map((params) => params.triggerTimeoutSeconds)).toEqual([undefined, 30, undefined])
      expect(texts(1)).toEqual(['limited'])
      expect(texts(2)).toEqual(['next'])
      expect(JSON.stringify(anomalies)).toContain('"timed-out"')
    } finally {
      heldTurn = undefined
      conversation = null
    }
  })

  test('records the finished run without moving updatedAt, which means "configuration changed"', async () => {
    triggerWrites.length = 0
    conversation = { sessionId, userId: PRINCIPAL_ID, teamId: 'team-1' }
    try {
      await executeTrigger(bound, undefined, { runKind: 'scheduled', fireId: 'done' })
    } finally {
      conversation = null
    }
    const lastRunWrite = triggerWrites.find((write) => write.$set && 'lastRunAt' in write.$set)

    expect(lastRunWrite?.$set).toBeDefined()
    expect(lastRunWrite?.$set).not.toHaveProperty('updatedAt')
  })

  // MEP-781: the scheduler's slot rides on the queued message, so the turn that runs it, however
  // late, clears that slot's "did not run" and nothing else; a Run now carries no slot.
  test('a scheduled fire carries its slot to the run that clears it', async () => {
    const slotWrites = async (runKind: 'scheduled' | 'manual', fireId: string) => {
      triggerWrites.length = 0
      conversation = { sessionId, userId: PRINCIPAL_ID, teamId: 'team-1' }
      try {
        await executeTrigger(bound, undefined, {
          runKind,
          fireId,
          scheduledFor: new Date('2026-12-14T09:00:00Z'),
        })
      } finally {
        conversation = null
      }

      // The history's settling write (writeRunSettled): which slot's "did not run" it drops.
      return (triggerWrites as unknown[])
        .filter((write) => Array.isArray(write))
        .map((write) => /"\$eq":\["\$\$a\.id",("[^"]*"|null)\]/.exec(JSON.stringify(write))?.[1])
    }

    expect(await slotWrites('scheduled', 'slot-0900')).toEqual([
      '"scheduled:2026-12-14T09:00:00.000Z"',
    ])
    expect(await slotWrites('manual', 'run-now')).toEqual(['null'])
  })

  test('does not wake or restore an archived session', async () => {
    runs.length = 0
    conversation = { sessionId, userId: PRINCIPAL_ID, teamId: 'team-1', archivedAt: new Date() }
    try {
      await expect(
        executeTrigger(bound, undefined, { runKind: 'scheduled', fireId: 'archived' }),
      ).rejects.toMatchObject({ code: 'trigger_target_session_archived' })
    } finally {
      conversation = null
    }
    expect(runs).toHaveLength(0)
  })
})

test('a bound channel Trigger posts once to the shared chat instead of running the channel as an agent', async () => {
  channelPosts.length = 0
  runs.length = 0
  const sessionId = 'imported-shared-chat'

  conversation = {
    sessionId,
    userId: PRINCIPAL_ID,
    teamId: 'team-1',
    kind: 'channel',
    agentSessionIds: [],
  }
  try {
    const trigger = { ...legacyTrigger, targetSessionId: sessionId }

    await executeTrigger(trigger, undefined, { runKind: 'scheduled', fireId: 'same-fire' })
    await executeTrigger(trigger, undefined, { runKind: 'scheduled', fireId: 'same-fire' })
    expect(channelPosts).toHaveLength(1)
    expect(channelPosts[0]?.sessionId).toBe(sessionId)
    expect(channelPosts[0]?.messages[0]).toHaveProperty('metadata.startsQuestionChain', [
      expect.any(String),
    ])
    expect(runs).toHaveLength(0)
  } finally {
    conversation = null
    channelPosts.length = 0
  }
})

test('a private reconnect cannot post if its bound destination has become a channel', async () => {
  const sessionId = 'changed-channel'
  const trigger = { ...legacyTrigger, targetSessionId: sessionId }

  channelPosts.length = 0
  runs.length = 0
  conversation = { sessionId, userId: PRINCIPAL_ID, teamId: 'team-1', kind: 'channel' }
  try {
    await executeTrigger(trigger, undefined, {
      runKind: 'manual',
      fireId: 'prior-choice',
      routineRecovery: 'prior-choice',
    })
    expect(channelPosts).toHaveLength(0)
    expect(runs).toHaveLength(0)
  } finally {
    conversation = null
    channelPosts.length = 0
  }
})

describe('a fire a reads check let through', () => {
  const target = (extra: Record<string, unknown> = {}) =>
    ({
      sessionId: 'private-task',
      userId: PRINCIPAL_ID,
      teamId: 'team-1',
      agentSessionIds: [],
      ...extra,
    }) as never
  const delivery = (gateConsent?: string) => ({
    outside: [],
    trigger: { id: 'trigger-1', kind: 'scheduled' as const },
    ...(gateConsent ? { gateConsent } : {}),
  })
  const trigger = { ...legacyTrigger, targetSessionId: 'private-task' }

  test('is never published to an outside channel, where an ordinary fire still is', async () => {
    channelPosts.length = 0
    await deliverToTargetSession(
      trigger,
      target({ kind: 'channel', sessionId: 'shared-chat' }),
      'text',
      delivery('owner:1'),
    )
    expect(channelPosts).toHaveLength(0)
    await deliverToTargetSession(
      trigger,
      target({ kind: 'channel', sessionId: 'shared-chat' }),
      'text',
      delivery(),
    )
    expect(channelPosts).toHaveLength(1)
    channelPosts.length = 0
  })

  describe('with the check standing in what is stored now', () => {
    const owner = PRINCIPAL_ID
    const approvedAt = new Date('2026-12-21T10:00:00.000Z')
    const gate = (consent: Record<string, unknown> = {}) => ({
      kind: 'reads',
      steps: [{ op: 'notes_changed' }],
      ownerConsent: { approvedBy: owner, approvedAt, ...consent },
    })
    const stamp = `${owner}:${String(approvedAt.getTime())}`
    const fireOf = () => ({
      outside: [],
      trigger: { id: legacyTrigger._id!.toHexString(), kind: 'scheduled' as const },
      gateConsent: stamp,
    })
    const task = {
      sessionId: 'private-task',
      userId: owner,
      teamId: 'team-1',
      generalAccess: 'none',
      metadata: { source: 'app' },
      agentSessionIds: [],
    }
    const live = (scheduledGate: unknown = gate()) => ({
      _id: legacyTrigger._id,
      userId: owner,
      teamId: 'team-1',
      enabled: true,
      targetSessionId: 'private-task',
      scheduledGate,
    })
    const fire = async () => {
      const { run } = await deliverToTargetSession(trigger, conversation as never, 'text', fireOf())

      await run
    }

    beforeEach(() => {
      runs.length = 0
      conversation = { ...task }
      liveTrigger = live()
      linkedSessions = []
      onHistoryRead = undefined
      Object.assign(config.mexericaGateReads, { enabled: true })
    })
    afterEach(() => {
      conversation = null
      liveTrigger = null
      linkedSessions = []
      onHistoryRead = undefined
      Object.assign(config.mexericaGateReads, { enabled: false })
    })

    test('control: with everything in place the turn runs', async () => {
      await fire()
      expect(runs).toHaveLength(1)
    })

    test.each([
      ['the consent was taken back', () => live(gate({ revokedAt: new Date() }))],
      ['the gate was saved again with a new consent', () => live(gate({ approvedAt: new Date() }))],
      [
        'the person who agreed is not the Trigger’s owner',
        () => live(gate({ approvedBy: 'someone' })),
      ],
      ['the check was taken away', () => live(null)],
      ['it is now another Task’s Trigger', () => ({ ...live(), targetSessionId: 'other-task' })],
    ])('no turn starts when %s', async (_name, change) => {
      liveTrigger = change()
      await fire()
      expect(runs).toHaveLength(0)
    })

    test('no turn starts when the Task is linked to an outside channel, or the switch is off', async () => {
      linkedSessions = ['private-task']
      await fire()
      Object.assign(config.mexericaGateReads, { enabled: false })
      linkedSessions = []
      await fire()
      expect(runs).toHaveLength(0)
    })

    test('no turn starts when the check stops standing while the history is being read', async () => {
      anomalies.length = 0
      onHistoryRead = () => {
        liveTrigger = live(gate({ revokedAt: new Date() }))
      }
      await fire()
      expect(runs).toHaveLength(0)
      expect(anomalies).toHaveLength(1)
      expect(JSON.stringify(anomalies)).toContain('check_not_standing')
    })

    test('nothing is posted to an outside channel on the way', async () => {
      channelPosts.length = 0
      await fire()
      expect(channelPosts).toHaveLength(0)
    })
  })
})
