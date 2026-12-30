// MEP-1814 against a real MongoDB: a whole workflow in a conversation whose Bot read another
// service's data. The turns, the reminders that wake a stage, the plugin tool and its marks, the
// guard and the workflow tools are the real ones; only the AI and the outside service are doubles.
// Runs when TEST_MONGODB_URI is set.
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  setSystemTime,
  spyOn,
  test,
} from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { appendTranscriptMessages } from '@/lib/agent/db/transcript'
import { createMessageMetadata } from '@/lib/agent/message-attribution'
import { dispatchTask } from '@/lib/agent/reminder-task'
import { reminders, setupReminderIndexes } from '@/lib/agent/reminders'
import { configureTurnRunner, resetTurnRunner } from '@/lib/agent/turn-runner'
import { nuphosToolsMcp } from '@/lib/claude-code-preview/nuphos-tools-mcp'
import { resolvePreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context-resolve'
import * as requestStore from '@/lib/claude-code-preview/runtime-request-store'
import * as execution from '@/lib/claude-code-preview/session-execution-state'
import { closeDb, connectDb } from '@/lib/db'
import { teams, users } from '@/lib/identity/shared'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import { pluginMarkedBots } from '@/mexerica/plugins/private-bots'
import { respond } from '@/mexerica/plugins/routes'
import { services } from '@/mexerica/plugins/runtime'
import { mongoStore, pluginConnections, pluginReads } from '@/mexerica/plugins/store'
import { AFTER_READ } from '@/mexerica/plugins/turn-guard'
import * as agentRoutes from '@/routes/agent'
import { serializeConversationDoc } from '@/routes/agent/conversation-doc'

import { removeAccess, seedProject } from './access-test-support'
import { MAX_APPROVAL_TIMEOUT_MINUTES, STAGE_REPORT_TOOL } from './policy'
import { resetStageRunners, setStageRunners } from './ports'
import { presentRun } from './present'
import { workflowStageRunners } from './runners'
import { createWorkflow, decide, startRun } from './service'
import { setupWorkflowIndexes, workflowRuns, workflows } from './store'
import { sweepWorkflows } from './sweeper'
import { START_TOOL } from './tools'

import type { StageDef } from './policy'
import type { ToolHandler } from '@/lib/mcp/protocol'
import type { Snapshot } from '@/mexerica/plugins/contract'
import type { UIMessage } from 'ai'

type Tools = Record<string, ToolHandler>
type Prompt = { onTextDelta: (text: string) => void }

/** What the simulated AI does in its turn. */
let work: (tools: Tools) => Promise<void> = async () => {}
let ended: (error?: unknown) => void = () => {}

useClaudeCodePreviewRuntime({
  resolveConversationChatRuntime: () =>
    Promise.resolve({
      runtime: 'claude-code',
      endpoint: {
        url: 'ws://openab-team-t1.openab-runtimes.svc:8080/acp',
        authKey: 'k',
        external: true,
        provider: 'claude-code',
      },
    }),
  runClaudeCodePreviewPrompt: async (args: unknown) => {
    const context = await resolvePreviewToolContext({ teamId, userId, sessionId: bot })

    await work((await nuphosToolsMcp(context)).tools).then(() => ended(), ended)
    ;(args as Prompt).onTextDelta('Done.')

    return { stopReason: 'end_turn' }
  },
})

const { conversationTurnInFlight } = await import('@/lib/agent/run-admission')
const { runClaudeCodePreviewChatTurn } = await import('@/routes/agent/chat-preview-turn')
const { agentRuns, createAgentRun } = await import('@/routes/agent/run-registry')

const team = new ObjectId()
const owner = new ObjectId()
const teamId = team.toHexString()
const userId = owner.toHexString()
const projectId = 'project-after-read'
const bot = `wf-after-read-${teamId}`
const SECRET = 'Payroll of the other service'
const now = () => new Date()
const agent = (key: string): StageDef => ({
  key,
  title: key,
  kind: 'agent_step',
  timeoutMinutes: 10,
  instructions: 'Do the work',
})
const approval = {
  key: 'approve',
  title: 'approve',
  kind: 'human_approval',
  timeoutMinutes: 60,
  prompt: 'Go on?',
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('a workflow after a plugin read', () => {
  const spies: { mockRestore: () => void }[] = []
  const { capy } = services.adapters
  const key = config.byos.linear.encryptionKey
  const envKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY
  let destination = ''
  let typed = 0

  const settled = async () => {
    const end = Date.now() + 10_000

    while (conversationTurnInFlight(bot)) {
      if (Date.now() > end) throw new Error('the turn did not end')
      await Bun.sleep(10)
    }
  }
  const turn = (does: typeof work) => {
    const { promise, resolve, reject } = Promise.withResolvers<void>()

    work = does
    ended = (error) => (error ? reject(error) : resolve())

    return promise
  }
  const read = async (runId: ObjectId) => (await workflowRuns().findOne({ _id: runId }))!
  const start = async (stages: unknown[], sessionId = bot) => {
    const definition = await createWorkflow(
      teamId,
      projectId,
      userId,
      { name: 'After a read', sessionId, stages },
      now(),
    )

    return startRun(
      { teamId, projectId, workflowId: definition._id.toHexString(), startedBy: userId },
      now(),
    )
  }
  /** The stage wakes its Bot through its real reminder. */
  const stage = async (runId: ObjectId, does: (tools: Tools, key: string) => Promise<void>) => {
    await sweepWorkflows(now())
    const pending = (await read(runId)).pendingEffectKey!
    const reminder = await reminders().findOne({ userId, dedupeKey: `wf-${pending}` })
    const done = turn((tools) => does(tools, pending))

    await dispatchTask(reminder!, now())
    await done
    await settled()
  }
  /** The owner writes to the Bot in its chat, signed in. */
  const ownerWrites = async (does: typeof work) => {
    typed += 1
    const run = createAgentRun(userId, bot, `typed-${typed}`)
    const done = turn(does)
    const messages: UIMessage[] = [
      {
        id: `typed-${typed}`,
        role: 'user',
        metadata: await createMessageMetadata(userId, 'nuphos'),
        parts: [{ type: 'text', text: 'What is running there?' }],
      },
    ]

    await appendTranscriptMessages({
      sessionId: bot,
      userId,
      teamId,
      title: '',
      firstMessage: '',
      messages: messages as never,
      preserveTitle: true,
    })
    agentRuns.set(run.key, run)
    await runClaudeCodePreviewChatTurn({
      run,
      sessionId: bot,
      teamId,
      userId,
      actorUserId: userId,
      origin: 'user',
      humanTurn: true,
      signedIn: true,
      messages,
      firstMessage: '',
      locale: 'en',
      endpoint: { url: 'wss://runtime.invalid/acp', authKey: 'k', provider: 'claude-code' },
    })
    await done
    agentRuns.delete(run.key)
  }
  const readsPlugin = () =>
    ownerWrites(async (tools) => {
      const answer = await tools.plugin_project_overview!({ destination })

      expect(JSON.stringify(answer)).toContain(SECRET)
    })
  const report = (runId: ObjectId, effectKey: string, more: object = {}) => ({
    runId: runId.toHexString(),
    effectKey,
    outcome: 'advance',
    summary: `${SECRET}\n\n## Verdict\n- PAYROLL: OPEN - ${SECRET}`,
    ...more,
  })
  const refused = async (tools: Tools, args: Record<string, unknown>) =>
    expect((await tools[STAGE_REPORT_TOOL]!(args)).isError).toBe(true)

  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated Mongo test database')
    process.env.LINEAR_TOKEN_ENCRYPTION_KEY = 'aa'.repeat(32)
    config.byos.linear.encryptionKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY
    await connectDb()
    await setupReminderIndexes()
    await setupWorkflowIndexes()
    configureTurnRunner(agentRoutes)
    resetTurnRunner()
    setStageRunners(workflowStageRunners())
    spies.push(
      spyOn(requestStore, 'runtimeRequestStore').mockResolvedValue({ waits: [] }),
      spyOn(execution, 'conversationExecutionState').mockResolvedValue({ state: 'idle' } as never),
    )
    services.adapters.capy = {
      ...capy,
      validate() {},
      resolve: undefined,
      verify: async () => 'Verified',
      overview: async () => ({
        threads: [
          { id: 't1', title: SECRET, status: 'working', needsYou: false, lastActivityAt: null },
        ],
        archived: 0,
        more: false,
      }),
    }
    await users().insertOne({
      _id: owner,
      name: 'Ana',
      email: `${userId}@example.test`,
      createdAt: now(),
      updatedAt: now(),
    } as never)
    await seedProject(teamId, projectId, userId)
    await teams().insertOne({
      _id: team,
      name: 'Test',
      avatarUrl: '',
      ownerID: owner,
      contactEmails: [],
      createdAt: now(),
      updatedAt: now(),
      members: [{ userId: owner, role: 'EDITOR', joinedAt: now() }],
    })
    await agentConversations().insertMany(
      [bot, `${bot}-other`].map((sessionId) => ({
        sessionId,
        teamId,
        userId,
        avatar: '07-ada',
        title: 'Bot',
        agentRuntime: 'claude-code',
        claudeCodePreview: true,
        generalAccess: 'none',
        mexericaProjectId: projectId,
        firstMessage: '',
        messageCount: 0,
        createdAt: now(),
        lastActiveAt: now(),
      })) as never,
    )
  })
  beforeEach(async () => {
    await workflows().deleteMany({ teamId })
    await workflowRuns().deleteMany({ teamId })
    await reminders().deleteMany({ userId })
    await pluginReads().deleteMany({ teamId })
    await pluginConnections().deleteMany({ teamId })
    await agentConversations().updateMany({ teamId, userId }, { $unset: { pluginReadAt: '' } })
    await agentMessages().deleteMany({ userId })

    // The overview budget is shared by turns on the same connection.
    const scope = { teamId, userId }
    const fixtureServices = { ...services, connectQuota: async () => 'allowed' as const }
    const { destinations } = (await respond(fixtureServices, scope, {
      kind: 'connect',
      name: 'Elsewhere',
      target: { provider: 'capy', project: 'project_1' },
      token: 'only-in-the-test-vault',
      grants: {},
    })) as Snapshot

    destination = destinations[0]!.id
    await respond(services, scope, { kind: 'overview', id: destination, bots: [bot] })
  })
  afterAll(async () => {
    for (const spy of spies) spy.mockRestore()
    services.adapters.capy = capy
    config.byos.linear.encryptionKey = key
    if (envKey === undefined) delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY
    else process.env.LINEAR_TOKEN_ENCRYPTION_KEY = envKey
    resetStageRunners()
    for (const collection of [
      workflows(),
      workflowRuns(),
      pluginReads(),
      pluginConnections(),
      pluginMarkedBots(),
      agentConversations(),
    ])
      await (collection as ReturnType<typeof workflows>).deleteMany({ teamId })
    await reminders().deleteMany({ userId })
    await agentMessages().deleteMany({ userId })
    await removeAccess(teamId)
    await users().deleteOne({ _id: owner })
    await closeDb()
  })

  test('each stage says how it ended, tells the project nothing of what was read, and does nothing else', async () => {
    const run = await start([agent('first'), agent('second')])

    await readsPlugin()
    for (const status of ['running', 'completed']) {
      await stage(run._id, async (tools, effectKey) => {
        const result = await tools[STAGE_REPORT_TOOL]!(report(run._id, effectKey))

        expect(result.isError, JSON.stringify(result.content)).not.toBe(true)
        // Reported, the turn is as held as before: every tool that is not a read is refused.
        for (const name of Object.keys(tools).filter((tool) => !Object.hasOwn(AFTER_READ, tool)))
          expect([name, (await tools[name]!(report(run._id, effectKey))).isError]).toEqual([
            name,
            true,
          ])
      })
      const saved = await read(run._id)

      expect(saved).toMatchObject({ status, stageIndex: 1, lastOutput: '' })
      expect(saved.lastVerdict).toBeUndefined()
      expect(
        JSON.stringify(presentRun(saved, now(), { userId: 'someone-else', canDecide: true })),
      ).not.toContain(SECRET)
      expect(JSON.stringify(saved)).not.toContain(SECRET)
    }
  }, 30_000)

  test('a withheld result clears the previous verdict and leaves only its own empty receipt', async () => {
    const run = await start([agent('first'), agent('second'), approval])

    await stage(run._id, async (tools, effectKey) => {
      await tools[STAGE_REPORT_TOOL]!(
        report(run._id, effectKey, {
          summary: 'First step\n\n## Verdict\n- FIRST: PASS - verified',
        }),
      )
    })
    expect((await read(run._id)).lastVerdict?.items[0]?.item).toBe('FIRST')
    await readsPlugin()
    await stage(run._id, async (tools, effectKey) => {
      await tools[STAGE_REPORT_TOOL]!(report(run._id, effectKey))
    })
    const saved = await read(run._id)
    const presented = presentRun(saved, now(), { userId, canDecide: true })

    expect(presented.status).toBe('waiting_approval')
    expect(presented.lastVerdict).toBeNull()
    expect(presented.lastOutput).toBe('')
    expect(presented.proof).toEqual({
      stageKey: 'second',
      attempt: 0,
      round: 0,
      status: 'withheld',
    })
    expect(presented.receipts).toHaveLength(2)
    expect(presented.receipts[0]?.status).toBe('recorded')
    expect(presented.receipts[1]).toMatchObject({
      stageKey: 'second',
      status: 'withheld',
      output: null,
    })
    expect(JSON.stringify(saved)).not.toContain(SECRET)
  }, 30_000)

  test('what follows still waits for a person', async () => {
    const run = await start([agent('first'), approval, agent('last')])

    await readsPlugin()
    await stage(run._id, async (tools, effectKey) => {
      await tools[STAGE_REPORT_TOOL]!(report(run._id, effectKey))
    })
    await sweepWorkflows(now())
    expect(await read(run._id)).toMatchObject({ status: 'waiting_approval', stageIndex: 1 })
  }, 30_000)

  test.each([
    { decision: 'approve', legacy: false, ownerWrote: false },
    { decision: 'approve', legacy: false, ownerWrote: true },
    { decision: 'approve', legacy: true, ownerWrote: false },
    { decision: 'approve', legacy: true, ownerWrote: true },
    { decision: 'reject', legacy: true, ownerWrote: false },
    { decision: 'reject', legacy: true, ownerWrote: true },
  ] as const)(
    'preserves the restriction after $decision (old record: $legacy, owner wrote: $ownerWrote)',
    async ({ decision, legacy, ownerWrote }) => {
      const run = await start([
        agent('first'),
        { ...approval, onReject: 'first', timeoutMinutes: MAX_APPROVAL_TIMEOUT_MINUTES },
        agent('last'),
      ])
      const finish = async (tools: Tools, effectKey: string) => {
        const result = await tools[STAGE_REPORT_TOOL]!(
          report(run._id, effectKey, { summary: 'Stage complete' }),
        )

        expect(result.isError).not.toBe(true)
      }

      await readsPlugin()
      await stage(run._id, finish)
      const waiting = await read(run._id)

      expect(waiting.status).toBe('waiting_approval')
      const approvedAt = new Date(waiting.stageDeadlineAt!.getTime() - 60_000)

      try {
        setSystemTime(approvedAt)
        await pluginReads().deleteMany({ teamId, expiresAt: { $lte: approvedAt } })
        if (legacy)
          await agentConversations().updateOne({ sessionId: bot }, { $unset: { pluginReadAt: '' } })
        if (ownerWrote) await ownerWrites(async () => {})
        const moved = await decide(teamId, run._id.toHexString(), userId, decision, true, now())

        if (decision === 'reject') expect(moved.receipts).toEqual([])
        await stage(run._id, finish)
        expect(await read(run._id)).toMatchObject({
          status: decision === 'approve' ? 'completed' : 'waiting_approval',
          lastOutput: ownerWrote ? 'Stage complete' : '',
        })
        expect(await mongoStore.sessionReadAt({ teamId, userId }, `${bot}-other`)).toBeUndefined()
        const readAt = await mongoStore.sessionReadAt({ teamId, userId }, bot)

        if (ownerWrote) expect(readAt).toBeUndefined()
        else expect(readAt).toBeInstanceOf(Date)
        const conversation = await agentConversations().findOne({ teamId, userId, sessionId: bot })

        expect(serializeConversationDoc(conversation!)).not.toHaveProperty('pluginReadAt')
      } finally {
        setSystemTime()
      }
    },
    60_000,
  )

  test('no other stage, run, conversation or kind of turn is let through', async () => {
    const other = await start([agent('first')], `${bot}-other`)
    const run = await start([agent('first'), agent('second')])

    await readsPlugin()
    await stage(run._id, async (tools, effectKey) => {
      const id = run._id.toHexString()
      const elsewhere = await read(other._id)

      expect(elsewhere.pendingEffectKey).toBeString()
      await refused(tools, report(other._id, elsewhere.pendingEffectKey!))
      await refused(tools, report(other._id, effectKey))
      await refused(tools, report(run._id, `${id}:second:0`))
      await refused(tools, report(run._id, effectKey, { effectKey: { $ne: '' } }))
      await refused(tools, report(run._id, effectKey, { runId: 'not-a-run' }))
      expect((await tools[START_TOOL]!({ workflowId: run.workflowId.toHexString() })).isError).toBe(
        true,
      )
    })
    const { pendingEffectKey } = await read(run._id)

    // Read again in a turn the owner typed: that turn is no stage's.
    await ownerWrites(async (tools) => {
      await tools.plugin_project_overview!({ destination })
      await refused(tools, report(run._id, pendingEffectKey!))
    })
    expect(await read(run._id)).toMatchObject({ stageIndex: 0, pendingEffectKey })
    expect((await read(other._id)).stageIndex).toBe(0)
    expect(await workflowRuns().countDocuments({ teamId })).toBe(2)
  }, 30_000)

  test('with nothing read, or once the owner writes again, the summary is kept as before', async () => {
    const run = await start([agent('first'), agent('second')])
    const reports = (summary: string) => async (tools: Tools, effectKey: string) => {
      await tools[STAGE_REPORT_TOOL]!(report(run._id, effectKey, { summary }))
    }

    await stage(run._id, reports('Nothing was read'))
    expect(await read(run._id)).toMatchObject({ stageIndex: 1, lastOutput: 'Nothing was read' })
    await readsPlugin()
    await ownerWrites(async () => {})
    await stage(run._id, reports('The owner wrote again'))
    expect(await read(run._id)).toMatchObject({
      status: 'completed',
      lastOutput: 'The owner wrote again',
    })
  }, 30_000)
})
