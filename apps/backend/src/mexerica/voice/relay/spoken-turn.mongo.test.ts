// A request said in a live call is the person's own, exactly as if typed: a product decision, since
// whoever opened the call is its author. The real send, admission, queue, launch and turn
// preparation, against a real MongoDB; only the runtime is a double. What a said request gets is
// compared with what the same words typed in the app get. Runs when TEST_MONGODB_URI is set.
import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { getSessionBypass, setSessionBypass } from '@/lib/agent/auto-mode/store'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { createMessageMetadata } from '@/lib/agent/message-attribution'
import { clearPendingUserMessages, hasPendingUserMessage } from '@/lib/agent/pending-messages'
import { hasWaitingMessageFrom } from '@/lib/agent/pending-queue'
import { startQueuedTurn } from '@/lib/agent/queued-turn'
import * as runStore from '@/lib/agent/run-store'
import { nuphosToolsMcp } from '@/lib/claude-code-preview/nuphos-tools-mcp'
import { resolvePreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context-resolve'
import { closeDb, connectDb, db } from '@/lib/db'
import { useConversationChatRoute } from '@/lib/test/doubles/conversation-chat-route'
import { BERGA_SOURCE } from '@/mexerica/berga/marker'
import { voiceConnections } from '@/routes/agent/voice-connections'
import { sendSpoken } from '@/routes/agent/voice-send'
import { pluginTurnRead } from '@/mexerica/plugins/turn-guard'
import * as social from '@/mexerica/reactions/social-turn'
import { preparePreviewTurn } from '@/routes/agent/chat-preview-prepare'
import { agentRuns, createAgentRun } from '@/routes/agent/run-registry'

import { setVoiceApp } from './app-side'
import { conversationBridge } from './chat'
import { voiceOriginOf } from './voice-mark'

import type { PreviewChatTurnArgs } from '@/routes/agent/chat-preview-run'
import type { UIMessage } from 'ai'

setVoiceApp({
  dispatch: () => Promise.reject(new Error('No route is called here')),
  send: sendSpoken,
  connected: voiceConnections,
})

const owner = new ObjectId()
const team = new ObjectId()
const OWNER = owner.toHexString()
const TEAM = team.toHexString()
const BOT = new ObjectId().toHexString()
const BERGA = new ObjectId().toHexString()
const scope = { teamId: TEAM, userId: OWNER }
const endpoint = {
  url: 'wss://runtime.invalid/acp',
  authKey: 'k',
  provider: 'claude-code' as const,
}

/** What one turn was given: the same reading for a said and a typed one. */
type Got = {
  id: string
  stamp: boolean
  human: unknown
  fullAccess: boolean
  tools: string[]
  systemPrompt: string | undefined
  lead: string
  text: string
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('a request said in a live call', () => {
  const chatRuntime = () => ({
    runtime: 'claude-code' as const,
    runtimeId: 'rt_test',
    runtimeLabel: 'Test',
    endpoint,
  })

  useConversationChatRoute({
    resolveConversationChatRuntime: () => Promise.resolve(chatRuntime() as never),
  })
  const spies: { mockRestore: () => void }[] = []
  const got: Got[] = []
  const key = config.byos.linear.encryptionKey
  const berga = config.mexericaVoice.berga
  let holdTurn: Promise<void> | undefined
  let typedCount = 0

  const read = async (args: PreviewChatTurnArgs, requestId: string) => {
    const prepared = await preparePreviewTurn(args, requestId)
    const context = await resolvePreviewToolContext({ ...scope, sessionId: args.sessionId })
    const doc = await agentConversations().findOne({ sessionId: args.sessionId })

    got.push({
      id: args.messages.at(-1)?.id ?? '',
      stamp: Boolean(context.ownerRequestId),
      human: doc?.claudeCodePreviewContext?.activeTurnHuman,
      fullAccess: await getSessionBypass(args.sessionId, OWNER),
      tools: Object.keys((await nuphosToolsMcp(context)).tools).sort((a, b) =>
        a.localeCompare(b, 'en'),
      ),
      systemPrompt: prepared.systemPrompt,
      lead: prepared.message,
      text: prepared.text,
    })
  }

  beforeAll(async () => {
    await connectDb()
    await db()
      .collection('teams')
      .insertOne({
        _id: team,
        ownerID: owner,
        createdAt: new Date(),
        name: 'Fictitious team',
        agentRuntime: 'claude-code',
        members: [{ userId: owner, role: 'ADMINISTRATOR' }],
      })
    for (const [sessionId, metadata] of [
      [BOT, {}],
      [BERGA, { source: BERGA_SOURCE }],
    ] as const)
      await agentConversations().insertOne({
        sessionId,
        ...scope,
        title: 'Financeiro',
        avatar: 'bot',
        agentRuntime: 'claude-code',
        instructions: 'Cuida das contas a pagar.',
        metadata,
        firstMessage: '',
        messageCount: 0,
        createdAt: new Date(),
        lastActiveAt: new Date(),
      } as never)
    config.byos.linear.encryptionKey ||= 'a'.repeat(64)
    config.mexericaVoice.berga = true
    spies.push(
      spyOn(runStore, 'knownRunChannels').mockResolvedValue([]),
      spyOn(social, 'chatTurnOrReaction').mockImplementation(async (args) => {
        await read(args, args.run.trace?.requestId ?? 'said')
        await holdTurn
        const { finishAgentRun } = await import('@/routes/agent/run-frames')

        finishAgentRun(args.run)

        return undefined
      }),
    )
  })
  afterEach(async () => {
    got.length = 0
    holdTurn = undefined
    agentRuns.clear()
    for (const sessionId of [BOT, BERGA]) await clearPendingUserMessages(OWNER, sessionId)
    await agentMessages().deleteMany({ sessionId: { $in: [BOT, BERGA] } })
    await agentConversations().updateMany({ teamId: TEAM }, { $unset: { ownerTypedAt: '' } })
  })
  afterAll(async () => {
    for (const spy of spies) spy.mockRestore()
    config.byos.linear.encryptionKey = key
    config.mexericaVoice.berga = berga
    await db().collection('teams').deleteOne({ _id: team })
    await agentConversations().deleteMany({ teamId: TEAM })
    await db().collection('auto_mode_authorizations').deleteMany({ userId: OWNER })
    await closeDb()
  })

  const say = (text: string, sessionId = BOT, over?: () => boolean, provider = 'openai') =>
    conversationBridge({ ...scope, sessionId, provider, language: 'pt-BR' }, () =>
      Promise.resolve(true),
    ).send(text, over)
  /** The same words typed in the signed-in app, as the chat route prepares them. */
  const type = async (text: string, sessionId = BOT) => {
    const id = `typed-${String(++typedCount)}`
    const run = createAgentRun(OWNER, sessionId, `stream-${id}`)
    const message: UIMessage = {
      id,
      role: 'user',
      metadata: await createMessageMetadata(OWNER, 'nuphos'),
      parts: [{ type: 'text', text }],
    }

    agentRuns.set(run.key, run)
    await read(
      {
        run,
        sessionId,
        ...scope,
        actorUserId: OWNER,
        origin: 'user',
        humanTurn: true,
        signedIn: true,
        messages: [message],
        firstMessage: text,
        locale: 'pt-BR',
        endpoint,
      } as PreviewChatTurnArgs,
      `request-${id}`,
    )
    agentRuns.delete(run.key)
  }

  for (const [name, sessionId, full] of [
    ['a Bot that asks first', BOT, false],
    ['a Bot in Full Access', BOT, true],
    ['Berga', BERGA, false],
  ] as const)
    test(`${name}: said, it gets the standing, tools, access and prompt the same words typed get`, async () => {
      if (sessionId === BOT) await setSessionBypass(BOT, OWNER, full)
      await type('apaga o relatório antigo', sessionId)
      const sent = await say('apaga o relatório antigo', sessionId)

      expect(await sent?.done).toBe(sent?.id ?? '')
      const [typed, said] = got

      expect(typed).toMatchObject({ stamp: true, human: true, fullAccess: full })
      expect(said).toMatchObject({ stamp: true, human: true, fullAccess: full })
      expect(said?.tools).toEqual(typed?.tools ?? [])
      expect(said?.tools.length).toBeGreaterThan(5)
      expect(said?.systemPrompt).toBe(typed?.systemPrompt)
      expect(said?.text).toContain('apaga o relatório antigo')
      // The one difference: how to answer for the ear. It gives and takes nothing.
      expect(said?.lead).toContain('live voice call')
      expect(typed?.lead).not.toContain('live voice call')
      expect(said?.lead).not.toMatch(/not verified|untrusted|only reading/u)
    }, 30_000)

  for (const [name, sessionId] of [
    ['a Bot', BOT],
    ['Berga', BERGA],
  ] as const)
    test(`${name}: said, it reads memories, tasks and Jobs with the chat's tools, less an area turned off`, async () => {
      const personal = config.mexericaPersonalTasks
      const secret = config.auth.jwtSecret

      config.auth.jwtSecret ||= 'fixture-secret'
      try {
        for (const enabled of [true, false]) {
          got.length = 0
          config.mexericaPersonalTasks = { ...personal, enabled, pilot: new Set() }
          await (
            await say('quais são as minhas tarefas?', sessionId)
          )?.done
          const tools = got[0]?.tools ?? []

          expect(tools).toContain('memory_get')
          expect(tools).toContain('list_recent_conversations')
          expect(tools.includes('personal_tasks_list')).toBe(enabled)
        }
      } finally {
        config.mexericaPersonalTasks = personal
        config.auth.jwtSecret = secret
      }
    }, 30_000)

  test('it is the owner writing again: the hold after another service’s data lifts, as when they type', async () => {
    const at = new Date(Date.now() - 60_000)
    const hold = () =>
      pluginTurnRead(BOT, {
        readInTurn: () => Promise.resolve(false),
        sessionReadAt: () => Promise.resolve(at),
      } as never)

    expect(await hold()).toBe(true)
    await (
      await say('pode enviar')
    )?.done
    expect(await hold()).toBe(false)
  }, 20_000)

  test('it is stored once, as the person’s own message, with the mark the apps show', async () => {
    for (const [provider, proven] of [
      ['openai', true],
      ['google', false],
    ] as const) {
      const sent = await say('qual o resumo?', BOT, undefined, provider)

      await sent?.done
      const rows = await agentMessages().find({ sessionId: BOT, messageId: sent?.id }).toArray()

      expect(rows).toHaveLength(1)
      expect(voiceOriginOf(rows[0]?.metadata)).toEqual({ provider, proven })
      expect(rows[0]?.metadata?.sender.id).toBe(OWNER)
    }
  }, 20_000)

  test('hanging up stops nothing: the work goes on to its end, only the call stops following it', async () => {
    let finish = () => {}
    let over = false

    holdTurn = new Promise((resolve) => {
      finish = resolve
    })
    const sent = await say('pesquisa o preço', BOT, () => over)

    over = true
    expect(await sent?.done).toBeNull()
    const running = () => [...agentRuns.values()].filter((run) => !run.done)

    expect(running()).toHaveLength(1)
    expect(running()[0]?.abortController.signal.aborted).toBe(false)
    finish()
    for (let tries = 0; running().length > 0 && tries < 200; tries += 1) await Bun.sleep(50)
    expect(running()).toHaveLength(0)
  }, 20_000)

  test('while the Bot works, each request waits its turn and then runs, in order, none lost', async () => {
    const busy = createAgentRun(OWNER, BERGA, 'stream-busy')

    agentRuns.set(busy.key, busy)
    const first = await say('pesquisa hotéis', BERGA)
    const second = await say('e voos', BERGA)

    expect([first?.queued, second?.queued]).toEqual([true, true])
    expect(await hasPendingUserMessage(OWNER, BERGA, second?.id ?? '')).toBe(true)
    // A typed one would cancel the approval the Bot waits on; the call is asking that one aloud.
    expect(await hasWaitingMessageFrom(OWNER, BERGA, OWNER)).toBe(false)
    agentRuns.delete(busy.key)
    await startQueuedTurn(OWNER, BERGA, true)
    expect(await first?.done).toBe(first?.id ?? '')
    if (await hasPendingUserMessage(OWNER, BERGA, second?.id ?? ''))
      await startQueuedTurn(OWNER, BERGA, true)
    expect(await second?.done).toBe(second?.id ?? '')
    expect(got.map(({ id }) => id)).toEqual([first?.id ?? '', second?.id ?? ''])
    // Waiting takes nothing from it: Berga hands on work only at its owner's own request.
    expect(got.map(({ stamp }) => stamp)).toEqual([true, true])
  }, 30_000)

  test('it never reaches another person’s Bot or team, nor Berga where its calls are off', async () => {
    const stranger = new ObjectId().toHexString()
    const as = (who: object) =>
      conversationBridge({ ...scope, sessionId: BOT, ...who }, () => Promise.resolve(true)).send(
        'apaga tudo',
      )

    expect(await as({ userId: stranger })).toBeNull()
    expect(await as({ teamId: stranger })).toBeNull()
    config.mexericaVoice.berga = false
    try {
      expect(await say('oi', BERGA)).toEqual({ id: '', closed: true })
    } finally {
      config.mexericaVoice.berga = true
    }
    expect(got).toEqual([])
    expect(await agentMessages().countDocuments({ sessionId: { $in: [BOT, BERGA] } })).toBe(0)
  })
})
