// The four ways a Trigger fires reach fireTrigger: each stores its event values' ranges.
import '@/routes/agent'

import { afterEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useCredentialOptions } from '@/lib/test/doubles/credential-options'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useTriggerRunExecute } from '@/lib/test/doubles/trigger-run-execute'

import type { AgentCredentialAccess } from '@/lib/agent/db'
import type { AgentTrigger } from '@/lib/agent/trigger-db'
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
let conversation: {
  sessionId: string
  teamId: string
  userId: string
  archivedAt?: Date
  kind?: 'channel'
  agentSessionIds?: string[]
} | null = null
const channelPosts: { sessionId: string; messages: { id: string }[] }[] = []
let fires = 0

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
      updateOne: () => Promise.resolve({}),
      updateMany: () => Promise.resolve({}),
      findOne: (filter: { messageId?: string }) =>
        Promise.resolve(
          name === 'agent_conversations'
            ? conversation
            : name === 'agent_triggers'
              ? {}
              : name === 'agent_messages' &&
                  channelPosts.some((post) =>
                    post.messages.some((message) => message.id === filter.messageId),
                  )
                ? {}
                : null,
        ),
      // The turn reads its recent window: sorted newest first and limited. Its
      // fires, read by id, are not stored yet.
      find: () => ({
        toArray: () => Promise.resolve([]),
        sort: () => ({
          toArray: () => Promise.resolve(history),
          limit: () => ({ toArray: () => Promise.resolve([...history].reverse()) }),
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

    return { status: 'completed', finishReason: 'stop' }
  },
})

const { executeTrigger, fireTrigger } = await import('@/lib/agent/trigger-executor')
const { startQueuedTurn } = await import('@/lib/agent/queued-turn')
const { installQueuedTurnStarter } = await import('@/lib/agent/session-released')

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

const flag = config.mexericaTriggerEventValues
const sessionId = 'bound-session'
const template = 'Alert {{payload.status}} on {{trigger.name}}'
const bound = {
  ...legacyTrigger,
  targetSessionId: sessionId,
  messageTemplate: template,
} as AgentTrigger
const last = () => runs.at(-1)?.messages.at(-1)
const fired = async (fire: () => Promise<unknown>) => {
  runs.length = 0
  conversation = { sessionId, userId: PRINCIPAL_ID, teamId: 'team-1' }
  try {
    await fire()
    for (let i = 0; i < 100 && runs.length === 0; i++)
      await new Promise((resolve) => setTimeout(resolve, 1))
  } finally {
    conversation = null
  }
  const message = last()

  return {
    text: (message?.parts[0] as { text: string } | undefined)?.text,
    spans: (message?.metadata as { outsideSpans?: unknown } | undefined)?.outsideSpans,
  }
}
const run = (payload: unknown, kind: 'webhook' | 'manual' | 'scheduled') => async () => {
  fires += 1

  return (await fireTrigger(bound, payload, { runKind: kind, fireId: `${kind}-${String(fires)}` }))
    .run
}

afterEach(() => {
  config.mexericaTriggerEventValues = flag
})

test('a webhook delivery marks its payload values and keeps the text byte for byte', async () => {
  config.mexericaTriggerEventValues = true
  const on = await fired(run({ status: 'firing' }, 'webhook'))

  config.mexericaTriggerEventValues = false
  const off = await fired(run({ status: 'firing' }, 'webhook'))

  expect(on.text).toBe('Alert firing on nightly')
  expect(on.spans).toEqual([[6, 12]])
  expect(off.text).toBe(on.text)
  expect(off.spans).toBeUndefined()
})

test('a test fire marks the test payload it sends', async () => {
  config.mexericaTriggerEventValues = true
  const sent = await fired(run({ event: 'test_fire', status: 'test' }, 'manual'))

  expect(sent.text).toBe('Alert test on nightly')
  expect(sent.spans).toEqual([[6, 10]])
})

test('a scheduled fire has no payload and stores no ranges', async () => {
  config.mexericaTriggerEventValues = true
  const sent = await fired(run(undefined, 'scheduled'))

  expect(sent.text).toBe('Alert {{payload.status}} on nightly')
  expect(sent.spans).toBeUndefined()
})

test('held deliveries fired together mark the coalesced payload', async () => {
  config.mexericaTriggerEventValues = true
  const payload = { coalesced: 2, deliveries: [{ n: 1 }, { n: 2 }] }
  const sent = await fired(
    async () =>
      (
        await fireTrigger({ ...bound, messageTemplate: '{{payload.deliveries}}' }, payload, {
          runKind: 'webhook',
        })
      ).run,
  )

  expect(sent.text).toBe('[{"n":1},{"n":2}]')
  expect(sent.spans).toEqual([[0, 17]])
})
