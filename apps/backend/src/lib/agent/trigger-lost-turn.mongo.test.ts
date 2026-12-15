// MEP-781, end to end against a real database: a scheduled fire whose runtime connection drops
// mid-turn, through runTurn -> runAgentForTrigger -> runClaudeCodePreviewChatTurn, with only
// the runtime, the conversation store and identity standing in. The fire's slot is settled once
// a restart is ruled in or out, never as a success before: a sweep's entry and alert for it stay
// until then, so the loss is kept, once, whatever the runtime says and whichever write fails.
import '@/routes/agent'

import { afterAll, afterEach, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { MongoClient, ObjectId } from 'mongodb'

import { sessionsByConversation } from '@/lib/claude-code-preview/agent-chat-registry'
import { OpenAbConnectionLostError } from '@/lib/claude-code-preview/openab-acp-errors'
import { closeDb, connectDb } from '@/lib/db'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useAgentTranscript } from '@/lib/test/doubles/agent-transcript'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import { useIdentity } from '@/lib/test/doubles/identity'
import { usePushNotify } from '@/lib/test/doubles/push-notify'
import { useRedis } from '@/lib/test/doubles/redis'

import { startConversationTurn } from './conversation-turn'
import { systemSender } from './message-metadata'
import { clearPendingUserMessages } from './pending-messages'
import { listPendingUserMessages } from './pending-queue'
import { agentTriggers } from './trigger-db'
import { sweepMissedTriggerRuns } from './trigger-missed-runs'

import type { AgentConversation, AgentCredentialAccess } from './db'
import type { TeamSession } from '@/lib/claude-code-preview/team-openab-runtime'

const TEAM = new ObjectId().toHexString()
const SLOT = new Date('2026-12-14T09:00:00Z')
const SLOT_ID = `scheduled:${SLOT.toISOString()}`
const conversation = {
  sessionId: 'task',
  userId: 'owner',
  teamId: TEAM,
  title: 'Nightly',
  firstMessage: 'Nightly check',
  credentialAccess: { awsRoleIds: [] } as unknown as AgentCredentialAccess,
  agentRuntime: 'claude-code',
  runtimeId: 'abcdefabcdefabcdefabcdef',
} as AgentConversation
/** Whether the runtime's prompt runs a tool before its connection drops. */
let ranTool = true
/** What the Trigger's owner was told, by title. */
const nudges: string[] = []

useRedis({ redisEnabled: () => false, withRedis: async () => null })
useIdentity({
  getTeamMembership: async () => ({ role: 'MEMBER' }),
  signNuphosToken: () => 'test-token',
})
usePushNotify({
  notifyNudge: (_userIds, push) => {
    nudges.push(push.title ?? '')
  },
})

const cursor = () => ({
  sort: () => cursor(),
  limit: () => cursor(),
  project: () => cursor(),
  toArray: async () => [],
})

useAgentDb({
  agentMessages: () => ({ findOne: async () => null, find: () => cursor() }),
  getConversationBySessionId: async () => conversation,
  getConversationWithMessages: async () => ({ conversation, messages: [] }),
  appendTranscriptMessages: async (args) => ({ isNew: false, count: args.messages.length }),
  appendConversationMessages: async () => {},
})
useAgentTranscript({ persistAcceptedConversationTurn: async () => ({ isNew: false }) })
useClaudeCodePreviewRuntime({
  resolveConversationChatRuntime: async () => ({
    runtime: 'claude-code',
    endpoint: { url: 'ws://runtime.invalid/acp', authKey: 'test' },
  }),
  runClaudeCodePreviewPrompt: async (args) => {
    if (ranTool)
      args.onAgentUpdate?.({
        kind: 'tool',
        toolCallId: 'write',
        title: 'Write file',
        status: 'completed',
        rawInput: { path: 'report.md' },
        rawOutput: 'saved',
      })
    // The runtime admitted the prompt, then its connection dropped.
    throw new OpenAbConnectionLostError('The computer running this agent is offline', true)
  },
})

/** How the runtime comes back: restarted (idle, no outcome), still on the turn, or unknown. */
function reattach(back: 'restarted' | 'kept' | 'unknown') {
  sessionsByConversation.set(`${TEAM}:task`, {
    openabSessionId: 'sess-1',
    reattached: Promise.resolve(true),
    client: {
      getSessionExecutionState: async () => {
        if (back === 'unknown') throw new Error('runtime state unreadable')

        return back === 'restarted' ? { state: 'idle' } : { state: 'active' }
      },
    },
  } as unknown as TeamSession)
}

/** A routine the 5-minute sweep already found had not run at 09:00, and told its owner. */
async function missedRoutine(): Promise<string> {
  // Alone, so the sweep below finds no earlier scenario's routine.
  await agentTriggers().deleteMany({ teamId: TEAM })
  const { insertedId } = await agentTriggers().insertOne({
    userId: 'owner',
    teamId: TEAM,
    name: 'Nightly',
    triggerType: 'cron',
    cronExpression: '0 * * * *',
    timeZone: 'UTC',
    targetSessionId: 'task',
    messageTemplate: 'Nightly check',
    enabled: true,
    configRevision: 1,
    lastFiredAt: new Date('2026-12-14T08:00:04Z'),
    failedRunCount: 1,
    createdAt: new Date('2026-12-01T00:00:00Z'),
    updatedAt: new Date('2026-12-01T00:00:00Z'),
  })

  nudges.length = 0
  await sweepMissedTriggerRuns(new Date(0), new Date('2026-12-14T09:16:00Z'))

  return insertedId.toHexString()
}

async function state(triggerId: string) {
  const row = (await agentTriggers().findOne({ _id: new ObjectId(triggerId) }))!

  return {
    history: (row.runAnomalies ?? []).map((entry) => [entry.id, entry.reason, !!entry.firedAt]),
    marker: row.missedRunAt?.toISOString(),
    ran: !!row.lastRunAt,
    failures: row.failedRunCount,
    queued: (await listPendingUserMessages('owner', 'task')).map((m) => m.id),
  }
}

/** The 09:00 fire, late, through the normal durable path; then the restart check settles. */
async function lateFire(triggerId: string) {
  const { run } = await startConversationTurn(
    {
      userId: 'owner',
      teamId: TEAM,
      targetSessionId: 'task',
      messageId: `fire-${triggerId}`,
      locale: 'en',
      trigger: { id: triggerId, kind: 'scheduled', fireId: 'job-0900' },
      scheduledFor: SLOT.toISOString(),
    },
    conversation,
    'Nightly check',
    'agent.resource',
    systemSender(`trigger:${triggerId}`, 'Nightly'),
  )
  const finishReason = await run
  // The restart check runs after the turn settles: wait until the Trigger stops changing.
  let last = ''

  for (let tries = 0; tries < 40; tries++) {
    await Bun.sleep(100)
    const now = JSON.stringify(await state(triggerId))

    if (now === last && tries > 4) break
    last = now
  }

  return finishReason
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('MEP-781: a lost turn settles its slot', () => {
  setDefaultTimeout(30_000)

  let admin: MongoClient

  beforeAll(async () => {
    await connectDb()
    admin = await MongoClient.connect(process.env.TEST_MONGODB_URI!)
  })
  afterEach(async () => {
    sessionsByConversation.delete(`${TEAM}:task`)
    await clearPendingUserMessages('owner', 'task')
  })
  afterAll(async () => {
    await agentTriggers().deleteMany({ teamId: TEAM })
    await admin.close()
    await closeDb()
  })

  test('a restart after tools turns the sweep’s entry into the cut-off, with one alert', async () => {
    const id = await missedRoutine()

    ranTool = true
    reattach('restarted')
    expect(await lateFire(id)).toBe('connection-lost-after-tools')
    expect(await state(id)).toEqual({
      history: [[SLOT_ID, 'cut-off-after-tools', true]],
      marker: SLOT.toISOString(),
      ran: true,
      failures: undefined,
      queued: [],
    })
    expect(nudges).toEqual(['Trigger missed a run'])
  })

  test('a failed cut-off write still leaves the slot’s loss in the history', async () => {
    const id = await missedRoutine()
    const namespace = `${agentTriggers().dbName}.${agentTriggers().collectionName}`
    const failPoint = (mode: unknown) =>
      admin.db('admin').command({
        configureFailPoint: 'failCommand',
        mode,
        data: { failCommands: ['findAndModify'], errorCode: 2, namespace },
      })

    ranTool = true
    reattach('restarted')
    await failPoint({ times: 1 })
    try {
      await lateFire(id)
    } finally {
      await failPoint('off')
    }
    expect(await state(id)).toMatchObject({
      history: [[SLOT_ID, 'did-not-run', false]],
      marker: SLOT.toISOString(),
      queued: [],
    })
    expect(nudges).toEqual(['Trigger missed a run'])
  })

  test('a runtime that kept the turn ran its slot, with or without tools', async () => {
    for (const tools of [true, false]) {
      const id = await missedRoutine()

      ranTool = tools
      reattach('kept')
      await lateFire(id)
      expect(await state(id)).toEqual({
        history: [],
        marker: undefined,
        ran: true,
        failures: undefined,
        queued: [],
      })
      expect(nudges).toEqual(['Trigger missed a run'])
    }
  })

  test('a restart before any tool sends the fire again and keeps its slot’s loss', async () => {
    const id = await missedRoutine()

    ranTool = false
    reattach('restarted')
    expect(await lateFire(id)).toBe('connection-lost')
    expect(await state(id)).toEqual({
      history: [[SLOT_ID, 'did-not-run', false]],
      marker: SLOT.toISOString(),
      ran: false,
      failures: 1,
      queued: [`fire-${id}`],
    })
    expect(nudges).toEqual(['Trigger missed a run'])
  })

  test('a restart that cannot be told keeps the loss, though the fire started', async () => {
    const id = await missedRoutine()

    ranTool = true
    reattach('unknown')
    await lateFire(id)
    expect(await state(id)).toEqual({
      history: [[SLOT_ID, 'did-not-run', false]],
      marker: SLOT.toISOString(),
      ran: true,
      failures: undefined,
      queued: [],
    })
    expect(nudges).toEqual(['Trigger missed a run'])
  })
})
