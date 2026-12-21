// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A turn sends by rule only while every tool it ran is one of the plan's own (MEP-1421).
import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'

import { proposeInTurn } from './auto-dispatch'
import { harness as fixture, person, proven, rule } from './auto-dispatch.fixture'
import { pluginMarkedBots } from './private-bots'
import { pluginConnections, pluginPlans, pluginReads } from './store'
import { guardProjectReads, permissionAfterPluginRead } from './turn-guard'

import type { handleOpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-permission-bridge'

type Bridge = NonNullable<Parameters<typeof handleOpenAbPermissionRequest>[1]>

const database = Boolean(process.env.TEST_MONGODB_URI)
const teamId = randomUUID()
const oldKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY
const oldConfigKey = config.byos.linear.encryptionKey

/** A connection with the rule, a turn that runs `tools` first, then the plan in that same turn. */
async function turnRunning(tools: string[]) {
  const h = fixture(teamId)
  const c = await h.connect('capy')
  const turnKey = `turn-${randomUUID()}`
  const [guarded] = guardProjectReads(
    [
      {
        definitions: [],
        handlers: () =>
          Object.fromEntries(tools.map((name) => [name, async () => ({ content: [] })])),
      } as never,
    ],
    { ...h.owner, sessionId: 'chat', turnKey } as never,
  )

  await h.user({ kind: 'autoDispatch', id: c.id, botId: 'bento', rule })
  for (const name of tools) await guarded!.handlers({} as never)[name]!({})
  const propose = () =>
    proposeInTurn(
      h.deps,
      h.who,
      { project: c.name, steps: [{ destination: c.id, prompt: 'Fix', result: false }] },
      turnKey,
      { ...person, turnKey },
      { held: async () => false, onlyReads: async () => false, records: proven },
    )

  return { h, turnKey, propose }
}

describe.skipIf(!database)('Plugins • tools a turn may run and still send by rule', () => {
  beforeAll(async () => {
    if (config.mongoUri !== process.env.TEST_MONGODB_URI || !/test/i.test(config.mongoDb))
      throw new Error('Use an isolated test database')
    process.env.LINEAR_TOKEN_ENCRYPTION_KEY = 'aa'.repeat(32)
    config.byos.linear.encryptionKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY
    await connectDb()
  })
  afterAll(async () => {
    if (oldKey === undefined) delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY
    else process.env.LINEAR_TOKEN_ENCRYPTION_KEY = oldKey
    config.byos.linear.encryptionKey = oldConfigKey
    await pluginConnections().deleteMany({ teamId })
    await pluginPlans().deleteMany({ teamId })
    await pluginReads().deleteMany({ teamId })
    await pluginMarkedBots().deleteMany({ teamId })
    await agentConversations().deleteMany({ teamId })
    await closeDb()
  })

  test.each(['web_search', 'wiki_read', 'bot_documents_read', 'a_tool_nobody_listed'])(
    'a turn that ran %s keeps the card with the reason',
    async (tool) => {
      const { h, propose } = await turnRunning([tool])
      const sent = await propose()

      expect(sent.approval).toBe('pending')
      expect(await h.plan(sent.planId)).toMatchObject({ state: 'draft', heldBy: 'untrusted' })
      expect(h.launches).toEqual([])
    },
  )

  test('a turn that ran only the plan’s own tools still sends by rule', async () => {
    const { propose } = await turnRunning(['plugin_destinations', 'plugin_status'])

    expect((await propose()).approval).toBe('sent_by_rule')
  })

  test('a native or MCP call in the turn keeps the card with the reason', async () => {
    const { h, turnKey, propose } = await turnRunning([])
    const now = new Date()
    const bridge: Bridge = {
      getSessionBypass: async () => true,
      registerWait: async (args) => ({ ...args, waitId: 'wait', createdAt: 0 }),
      hasPendingMessages: async () => false,
      awaitDecision: async () => ({ timedOut: true as const }),
    }

    await agentConversations().insertOne({
      sessionId: 'chat',
      userId: h.owner.userId,
      teamId,
      title: 'bot',
      firstMessage: '',
      createdAt: now,
      lastActiveAt: now,
      messageCount: 0,
      avatar: 'bot',
      claudeCodePreviewContext: { activeTurnKey: turnKey },
    } as never)
    await permissionAfterPluginRead(
      {
        userId: h.owner.userId,
        conversationId: 'chat',
        request: {
          sessionId: 's',
          toolCall: { toolCallId: 'fetch', title: 'WebFetch', rawInput: { url: 'https://x.test' } },
          options: [{ optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' }],
        },
        emit: () => {},
        handleTool: () => undefined,
      },
      { bridge, turnRead: async () => false, held: async () => false },
    )
    const sent = await propose()

    expect(await h.plan(sent.planId)).toMatchObject({ heldBy: 'untrusted' })
    expect(h.launches).toEqual([])
  })
})
