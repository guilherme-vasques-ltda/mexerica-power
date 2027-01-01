// A conversation with content from the person's Chrome sends no search and no address to another company,
// on every way there is to one. Real MongoDB: runs when TEST_MONGODB_URI is set.
import { fileURLToPath } from 'node:url'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { setSessionBypass } from '@/lib/agent/auto-mode/store'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { sessionsByConversation } from '@/lib/claude-code-preview/agent-chat-registry'
import { runClaudeCodePreviewPrompt } from '@/lib/claude-code-preview/agent-chat-runtime'
import { mintPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { bridgeDeps } from '@/lib/claude-code-preview/openab-permission-bridge'
import { withPageContext } from '@/lib/claude-code-preview/preview-prompt'
import { mergeToolHandlers } from '@/lib/claude-code-preview/preview-tool-context'
import { previewToolModules } from '@/lib/claude-code-preview/preview-tools'
import { closeDb, connectDb, db } from '@/lib/db'
import { teams, users } from '@/lib/identity/shared'
import { permissionAfterPluginRead } from '@/mexerica/plugins/turn-guard'
import { useConversationChatRoute } from '@/lib/test/doubles/conversation-chat-route'

import { chromeStepRefusal, markChromeRead, mayReadChrome } from './model-lock'
import { startRuntime } from './model-lock.fixture'
import {
  REFUSED_FREE_SEARCH,
  REFUSED_SERVICE,
  REFUSED_WEB,
  holdsGoogle,
  markGoogleRead,
  webRefusal,
} from './web-lock'

import type { LocalRuntimeStatus } from '@/lib/agent/devices/local-runtime/protocol'
import type { OpenAbProvider } from '@/lib/claude-code-preview/runtime-provider'

const OPENCODE_OWN = 'opencode/claude-opus-5-6'
const [team, owner, device] = Array.from({ length: 3 }, () => new ObjectId().toHexString()) as [
  string,
  string,
  string,
]
const chat = `web-${team}`
const from = `source-${team}`
const { endpoint, state, prompted, stop: stopRuntime } = startRuntime()

useConversationChatRoute({ resolveConversationChatRuntime: async () => ({ endpoint }) })

const runtimeOf = (provider: OpenAbProvider) =>
  localRuntimeId({ userId: owner, deviceId: device, provider })
const on = (provider: OpenAbProvider, model?: string) =>
  agentConversations().updateOne(
    { sessionId: chat },
    {
      $set: {
        agentRuntime: provider,
        runtimeId: runtimeOf(provider),
        ...(model ? { initialSessionConfig: { model } } : {}),
      },
    },
  )
const appAsks = (webSearchAsks?: string[]) =>
  runtimePresenceStore().claim(owner, device, 'conn', {
    conn: 'conn',
    seenAt: Date.now(),
    status: { agents: {}, webSearchAsks } as unknown as LocalRuntimeStatus,
  })
const send = (provider: OpenAbProvider, runtimeId: string = runtimeOf(provider)) =>
  runClaudeCodePreviewPrompt({
    teamId: team,
    conversationId: chat,
    userId: owner,
    locale: 'pt-BR',
    message: '',
    text: 'my page',
    endpoint: { ...endpoint, provider, runtimeId },
    signal: new AbortController().signal,
    onTextDelta: () => {},
  })

const OPTIONS = [
  { optionId: 'once', name: 'Allow once', kind: 'allow_once' },
  { optionId: 'always', name: 'Always', kind: 'allow_always' },
  { optionId: 'no', name: 'Reject', kind: 'reject_once' },
]

/** What the AI is told, asked as in a chat, and whether the person saw a card. They pick `picks`. */
async function asked(toolCall: Record<string, unknown>, picks = 'once') {
  let cards = 0
  const { outcome } = await permissionAfterPluginRead(
    {
      userId: owner,
      conversationId: chat,
      request: {
        sessionId: 'session',
        toolCall: { toolCallId: crypto.randomUUID(), ...toolCall } as never,
        options: OPTIONS,
      },
      emit: () => {},
      handleTool: () => {},
    },
    {
      // The chat's own, with the person in place of the runtime that holds the card.
      bridge: {
        ...bridgeDeps,
        registerWait: async (wait) => {
          cards++

          return { ...wait, waitId: 'wait', createdAt: 1 }
        },
        awaitDecision: async () => ({
          timedOut: false,
          decision: {
            payload: { decision: 'approved', selectedOptionId: picks },
            resolvedAt: 2,
          },
        }),
      },
    },
  )

  return { answer: 'optionId' in outcome ? outcome.optionId : outcome.outcome, cards }
}
const SEARCH = {
  title: 'my balance',
  kind: 'other',
  rawInput: { query: 'my balance', provider: 'exa' },
}
const HELPER = {
  title: 'task',
  kind: 'think',
  rawInput: { subagent_type: 'general', prompt: 'Search', description: 'Search' },
}
const page = (url: string) => ({ title: url, kind: 'fetch', rawInput: { url } })

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'searches in a conversation with Chrome content',
  () => {
    const research = config.mexericaResearch.enabled
    const websearch = config.mexericaWebsearch.enabled

    beforeAll(async () => {
      const now = new Date()

      await connectDb()
      await users().insertOne({
        _id: new ObjectId(owner),
        email: `${owner}@example.com`,
        name: 'Ana',
        language: 'pt-BR',
        createdAt: now,
        updatedAt: now,
      } as never)
      await teams().insertOne({
        _id: new ObjectId(team),
        name: 'Test',
        avatarUrl: '',
        ownerID: new ObjectId(owner),
        contactEmails: [],
        createdAt: now,
        updatedAt: now,
        members: [{ userId: new ObjectId(owner), role: 'EDITOR', joinedAt: now }],
      })
    })
    beforeEach(async () => {
      const now = new Date()

      state.model = OPENCODE_OWN
      prompted.length = 0
      sessionsByConversation.clear()
      await appAsks()
      await agentMessages().deleteMany({ sessionId: chat })
      await agentConversations().deleteMany({ teamId: team })
      await agentConversations().insertMany(
        [chat, from].map((sessionId) => ({
          sessionId,
          teamId: team,
          userId: owner,
          title: sessionId,
          firstMessage: '',
          messageCount: 0,
          generalAccess: 'none',
          agentRuntime: 'claude-code',
          avatar: 'bot',
          createdAt: now,
          updatedAt: now,
          lastActiveAt: now,
        })) as never[],
      )
      await setSessionBypass(chat, owner, false)
    })
    afterAll(async () => {
      Object.assign(config.mexericaResearch, { enabled: research })
      Object.assign(config.mexericaWebsearch, { enabled: websearch })
      await agentMessages().deleteMany({ sessionId: chat })
      await agentConversations().deleteMany({ teamId: team })
      await teams().deleteOne({ _id: new ObjectId(team) })
      await users().deleteOne({ _id: new ObjectId(owner) })
      await db().collection('agent_preview_sessions').deleteMany({ conversationId: chat })
      await stopRuntime()
      await closeDb()
    })

    test.each([
      ['opencode', OPENCODE_OWN],
      ['hermes', 'anthropic/claude-opus-5-6'],
      ['dsh', 'anthropic/claude-opus-5-6'],
      ['grok', 'grok-4.7'],
    ] as const)('%s answers only where the app asks before its search', async (provider, model) => {
      state.model = model
      await on(provider, model)
      await send(provider)
      expect(prompted).toHaveLength(1)

      await markChromeRead(chat)
      await expect(send(provider)).rejects.toThrow(
        'Use o Claude Code ou o Codex aqui. Esta IA volta a funcionar nesta conversa a partir da versão 0.187.0 do aplicativo de computador, ou 0.42.0 da CLI.',
      )
      expect(prompted).toHaveLength(1)

      await appAsks([provider])
      await send(provider)
      expect(prompted).toHaveLength(2)
    })

    test('an AI no app makes ask, or on the cloud machine, is refused with no version to wait for', async () => {
      const refusal =
        'Esta conversa tem conteúdo do seu Chrome, e esta IA pode enviar buscas a outras empresas. Use o Claude Code ou o Codex aqui.'

      await markChromeRead(chat)
      for (const provider of ['minimax', 'cursor', 'codebuddy'] as const) {
        await on(provider)
        expect(await send(provider).catch((error: Error) => error.message)).toBe(refusal)
      }
      expect(await send('hermes', 'cloud').catch((error: Error) => error.message)).toBe(refusal)
      expect(prompted).toHaveLength(0)
    })

    test('OpenCode with a model of another provider brings no search, and answers', async () => {
      state.model = 'anthropic/claude-opus-5-6'
      await on('opencode', state.model)
      await markChromeRead(chat)
      await send('opencode')
      expect(prompted).toHaveLength(1)
    })

    test('a conversation already open gets nothing of Chrome until its app asks', async () => {
      await on('opencode', OPENCODE_OWN)
      await markChromeRead(from)
      expect(await chromeStepRefusal(chat)).toBe('search')
      expect(await mayReadChrome(chat, [from])).toBe(false)
      await appAsks(['opencode'])
      expect(await chromeStepRefusal(chat)).toBeNull()
      expect(await mayReadChrome(chat, [from])).toBe(true)
    })

    test('the search and the helpers of OpenCode run as before, and stop with the mark', async () => {
      await on('opencode', OPENCODE_OWN)
      for (const call of [SEARCH, HELPER]) {
        expect(await asked(call)).toEqual({ answer: 'once', cards: 0 })
      }
      await markChromeRead(chat)
      for (const call of [SEARCH, HELPER]) {
        expect(await asked(call)).toEqual({ answer: 'no', cards: 0 })
      }
      // Full Access does not lift it.
      await setSessionBypass(chat, owner, true)
      for (const call of [SEARCH, HELPER, page('https://a.example/')]) {
        expect(await asked(call)).toEqual({ answer: 'no', cards: 0 })
      }
      // With no search to give a helper, it may start.
      await on('opencode', 'anthropic/claude-opus-5-6')
      expect(await asked(HELPER)).toEqual({ answer: 'once', cards: 0 })
    })

    test('"Always" for the pages of OpenCode holds until the mark', async () => {
      await on('opencode', 'anthropic/claude-opus-5-6')
      expect(await asked(page('https://a.example/'), 'always')).toEqual({
        answer: 'once',
        cards: 1,
      })
      expect(await asked(page('https://b.example/'))).toEqual({ answer: 'once', cards: 0 })
      await markChromeRead(chat)
      expect(await asked(page('https://b.example/'))).toEqual({ answer: 'no', cards: 0 })
    })

    test('"Always" for a site holds until the mark in the AIs that keep one of their own', async () => {
      // Cursor gives the address in the title alone.
      for (const [provider, ask] of [
        ['grok', page],
        ['cursor', (url: string) => ({ title: `Fetch ${url}`, kind: 'fetch' })],
      ] as const) {
        await agentConversations().updateOne(
          { sessionId: chat },
          { $unset: { mexericaOpensPages: '', mexericaChromeReadAt: '' } },
        )
        await on(provider)
        expect(await asked(ask('https://a.example/1'), 'always')).toEqual({
          answer: 'once',
          cards: 1,
        })
        expect(await asked(ask('https://a.example/2'))).toEqual({ answer: 'once', cards: 0 })
        expect(await asked(ask('https://b.example/'))).toEqual({ answer: 'once', cards: 1 })
        await markChromeRead(chat)
        expect(await asked(ask('https://a.example/2'))).toEqual({ answer: 'no', cards: 0 })
      }
    })

    test.each([
      'https://a.example/',
      'HTTPS://a.example/',
      'example.com/x',
      'https://a.example/?q=a b',
    ])('a page Cursor names as the model wrote it is refused: %s', async (address) => {
      await on('cursor')
      await setSessionBypass(chat, owner, true)
      await markChromeRead(chat)
      expect(await asked({ title: `Fetch ${address}`, kind: 'fetch' })).toEqual({
        answer: 'no',
        cards: 0,
      })
    })

    test('Claude Code keeps its own "Always", and its pages stop with the mark too', async () => {
      await on('claude-code')
      expect(await asked(page('https://a.example/'), 'always')).toEqual({
        answer: 'always',
        cards: 1,
      })
      expect((await asked(page('https://a.example/'))).cards).toBe(1)
      await markChromeRead(chat)
      expect(await asked(page('https://a.example/'))).toEqual({ answer: 'no', cards: 0 })
      expect(
        await asked({ title: 'Remove a file', kind: 'execute', rawInput: { command: 'rm a' } }),
      ).toEqual({ answer: 'once', cards: 1 })
    })

    test.each([
      ['web_search', { query: 'x' }, 'websearch'],
      ['web_fetch', { url: 'https://a.example' }, 'websearch'],
      ['social_search', { query: 'x' }, 'websearch'],
      ['research_search', { query: 'x' }, 'research'],
      ['research_read_page', { url: 'https://a.example' }, 'research'],
    ] as const)('%s, with a key of the person or not, sends nothing', async (name, args, kind) => {
      Object.assign(config.mexericaResearch, { enabled: kind === 'research' })
      Object.assign(config.mexericaWebsearch, { enabled: true })
      const ctx = { teamId: team, userId: owner, sessionId: chat, turnKey: 'turn' } as never
      const call = async () =>
        JSON.stringify(
          await mergeToolHandlers(await previewToolModules(ctx), ctx)[name]!({ ...args, bad: 1 }),
        )

      // Before the mark the call reaches the tool, which finds its own fault with it.
      expect(await call()).not.toContain(REFUSED_WEB)
      await markChromeRead(chat)
      expect(await call()).toContain(REFUSED_WEB)
    })

    test('content from Google keeps off only the searches that may train a model', async () => {
      await markGoogleRead(chat, 'notion')
      expect(await webRefusal(chat, 'free')).toBeNull()
      expect(await webRefusal(chat, 'exa')).toBeNull()
      expect(await holdsGoogle(chat)).toBe(false)
      await markGoogleRead(chat, 'gmail')
      expect(await holdsGoogle(chat)).toBe(true)
      expect(await webRefusal(chat, 'free')).toBe(REFUSED_FREE_SEARCH)
      for (const services of ['exa', 'parallel', 'tavily', 'keenable', 'brave,exa'])
        expect(await webRefusal(chat, services)).toBe(REFUSED_SERVICE)
      for (const services of ['brave', 'firecrawl', 'perplexity', 'searxng', 'brave,firecrawl'])
        expect(await webRefusal(chat, services)).toBeNull()
      expect(await webRefusal(chat)).toBeNull()

      await on('opencode', OPENCODE_OWN)
      for (const call of [SEARCH, HELPER]) {
        expect(await asked(call)).toEqual({ answer: 'no', cards: 0 })
      }
      expect(await asked(page('https://a.example/'))).toEqual({ answer: 'once', cards: 1 })
      // OpenCode gives its model no reason, so the turn does.
      const told = await withPageContext('ctx', { provider: 'opencode', sessionId: chat })

      expect(told).toContain(REFUSED_FREE_SEARCH)
      expect(await withPageContext('ctx', { provider: 'hermes', sessionId: chat })).toBe('ctx')
      // No AI is refused for it, also where the app is from before it asked.
      for (const provider of ['opencode', 'hermes', 'grok', 'minimax'] as const) {
        state.model = 'anthropic/claude-opus-5-6'
        await on(provider)
        await send(provider)
      }
      expect(prompted).toHaveLength(4)
    })

    test('the hook of Claude Code stops a page, whatever the site, only with the mark', async () => {
      const { app } = await import('@/index-app')
      const server = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: app.fetch })
      const base = `http://127.0.0.1:${String(server.port)}`
      const script = fileURLToPath(
        new URL(
          '../../lib/agent/builtin-skills/skills/_runtime/scripts/chrome-web.sh',
          import.meta.url,
        ),
      )
      const token = await mintPreviewMcpToken({
        userId: owner,
        sessionId: chat,
        teamId: team,
        apiOrigin: base,
      })
      const hook = async (env: Record<string, string>) => {
        const child = Bun.spawn(['bash', script], {
          env: { PATH: process.env.PATH ?? '', ...env },
          stderr: 'pipe',
        })
        const said = await new Response(child.stderr).text()

        return { code: await child.exited, said: said.trim() }
      }
      const env = {
        NUPHOS_BACKEND_URL: base,
        NUPHOS_TOKEN: token,
        NUPHOS_SESSION_ID: chat,
        NUPHOS_TEAM_ID: team,
      }

      expect(await hook(env)).toEqual({ code: 0, said: '' })
      await markChromeRead(chat)
      expect(await hook(env)).toEqual({ code: 2, said: REFUSED_WEB })
      expect((await hook({ ...env, NUPHOS_TOKEN: 'wrong' })).code).toBe(2)
      expect((await hook({})).code).toBe(0)
      await server.stop(true)
    })
  },
)
