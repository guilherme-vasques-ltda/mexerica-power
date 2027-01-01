// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'
import { Hono } from 'hono'

import { handleOpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-permission-bridge'
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'
import { noPlanFirst, usePlanFirst } from '@/lib/test/doubles/plan-first'
import { mexericaRole } from '@/mexerica/agent-prompt/mexerica-role'
import { askAccessCard, askChatCard } from '@/mexerica/computer-access/access-card'
import { commandApproval } from '@/mexerica/computer-access/command-approval'

import { newSkybergaChat } from './chat'
import { registerSkybergaChatRoutes } from './chat-routes'
import { NOT_IN_SKYBERGA, skybergaAnswer, skybergaChatSession } from './session-permission'

import type { ChatSession } from './session-permission'
import type { SkybergaRouteEnv } from './wiring'

usePlanFirst(noPlanFirst)

useReservedBoundary(noReservedBots)

const scope = { userId: 'owner', teamId: 'team', deviceId: 'mac' }

async function ask(
  title: string,
  session: ChatSession,
  { human = true, afterRead = false, rawInput = {} as unknown } = {},
) {
  const told: unknown[] = []
  let cards = 0
  const mode = session === 'acts' ? 'act' : session === 'shows' ? 'show' : null
  const result = await handleOpenAbPermissionRequest(
    {
      userId: 'owner',
      conversationId: 'skyberga',
      request: {
        sessionId: 's',
        toolCall: { toolCallId: 'call', title, rawInput },
        options: [
          { optionId: 'yes', name: 'Allow once', kind: 'allow_once' },
          { optionId: 'no', name: 'Reject', kind: 'reject_once' },
        ],
      },
      ...(human
        ? {
            skyberga: (call) =>
              skybergaAnswer({ ...scope, sessionId: 'skyberga', turnHuman: true }, call, {
                enabled: () => true,
                mode: async () => mode,
              }),
          }
        : {}),
      afterRead,
      emit: () => undefined,
      handleTool: (update) => told.push(update.contentText),
    },
    {
      getSessionBypass: async () => false,
      hasPendingMessages: async () => false,
      skybergaChat: async () => session,
      registerWait: async (wait) => {
        cards += 1

        return { ...wait, waitId: 'wait', createdAt: 0 }
      },
      awaitDecision: async () => ({ timedOut: true }),
    },
  )

  return {
    cards,
    told,
    answer: result.outcome.outcome === 'selected' ? result.outcome.optionId : null,
  }
}

const tool = (name: string) => `mcp__nuphos-tools__${name}`

test('with the session open, apps, Chrome, the terminal and other tools run with no card', async () => {
  for (const title of [tool('skyberga_steps'), tool('chrome_extension'), 'mcp__other__do', 'Edit'])
    expect(await ask(title, 'acts')).toMatchObject({ cards: 0, answer: 'yes' })
  expect(await ask('ls -la', 'acts', { rawInput: { command: 'ls -la' } })).toMatchObject({
    cards: 0,
    answer: 'yes',
  })
})

test('what still needs a person is turned down at once, never left on a card nobody sees', async () => {
  for (const result of [
    await ask(tool('vault_get'), 'acts'),
    await ask(tool('meeting_join'), 'acts'),
    await ask('rm -rf ~', 'acts', { rawInput: { command: 'rm -rf ~' } }),
    await ask(tool('skyberga_steps'), 'closed'),
    await ask('Edit', 'shows'),
    await ask('Edit', 'acts', { human: false }),
    await ask('Edit', 'acts', { afterRead: true }),
  ])
    expect(result).toMatchObject({ cards: 0, answer: 'no' })
  expect((await ask(tool('vault_get'), 'acts')).told).toContain(NOT_IN_SKYBERGA)
  expect(await ask(tool('skyberga_show'), 'shows')).toMatchObject({ cards: 0, answer: 'yes' })
})

test('any other chat keeps its card', async () => {
  expect((await ask('Edit', null)).cards).toBe(1)
})

test('a runtime that does not ask gets the same answer from the command and access gates', async () => {
  const mac = { deviceId: 'mac', label: 'Mac', ownerUserId: 'owner' }
  const turn = { userId: 'owner', teamId: 'team', sessionId: 'skyberga', origin: 'user' as const }
  let asked = 0
  const approve = (session: ChatSession, human = true) =>
    commandApproval({ ...turn, human }, 'codex', {
      bypass: async () => false,
      ownerBotChat: async () => null,
      skybergaChat: async () => session,
      ask: async () => {
        asked += 1

        return 'approved'
      },
    })!

  expect(await approve('acts')(mac, 'ls')).toBeNull()
  expect(await approve('acts')(mac, 'rm', undefined, false, true)).toBe(NOT_IN_SKYBERGA)
  expect(await approve('acts')(mac, 'item', undefined, true)).toBe(NOT_IN_SKYBERGA)
  expect(await approve('acts', false)(mac, 'ls')).toBe(NOT_IN_SKYBERGA)
  expect(await approve('closed')(mac, 'ls')).toBe(NOT_IN_SKYBERGA)
  expect(asked).toBe(0)
  expect(await approve(null)(mac, 'ls')).toBeNull()
  expect(asked).toBe(1)

  const deps = {
    publish: async () => {},
    register: async () => {
      asked += 1
    },
    awaitDecision: async () => ({ status: 'decided' as const, decision: { payload: {} } }),
    timeoutMs: 1,
    skybergaChat: async () => 'acts' as const,
  }
  const ctx = { userId: 'owner', sessionId: 'skyberga' }
  const args = { deviceId: 'mac', kind: 'apps' as const, label: 'Mac' }

  expect(await askAccessCard({ ...args, ctx: { ...ctx, turnHuman: true } }, deps)).toBe(true)
  expect(await askAccessCard({ ...args, ctx }, deps)).toBe(false)
  const card = { toolName: 'x', line: 'x', deviceId: 'mac', access: 'command' as const }

  expect(await askChatCard(ctx, card, deps)).toBe(false)
  expect(asked).toBe(1)
})

test('the session is looked up on the computer of that chat', async () => {
  const seen: unknown[] = []
  const at = (mode: unknown) =>
    skybergaChatSession('skyberga', {
      chat: async () => scope,
      mode: async (_turn, device) => {
        seen.push(device)

        return mode
      },
    })

  expect([await at('act'), await at('background'), await at('show'), await at(null)]).toEqual([
    'acts',
    'acts',
    'shows',
    'closed',
  ])
  expect(new Set(seen)).toEqual(new Set(['mac']))
})

test('a new chat is private, reaches one computer and no account, and has its own role', () => {
  const chat = newSkybergaChat(scope, 'pt-BR', { agentRuntime: 'codex', runtimeId: 'mine' })

  expect(chat).toMatchObject({
    skybergaChat: { deviceId: 'mac' },
    generalAccess: 'none',
    runtimeId: 'mine',
    credentialAccess: { deviceIds: ['mac'], allDevices: false, allCredentials: false },
  })
  expect(mexericaRole(chat, 'team', 'owner')).toContain('You are Skyberga')
})

test('only the person signed in to the app opens it, and only on a computer of their own', async () => {
  const opened: unknown[] = []
  const post = (vars: Record<string, unknown>, own = true) => {
    const app = new Hono<SkybergaRouteEnv>()

    app.use('*', async (c, next) => {
      c.set('userId', 'owner')
      c.set('teamId', 'team')
      for (const [key, value] of Object.entries(vars)) c.set(key as 'userId', value as string)
      await next()
    })
    registerSkybergaChatRoutes(
      app,
      () => true,
      async (chat) => {
        opened.push(chat)

        return { conversationId: 'skyberga' }
      },
      async () => own,
    )

    return app.request('/skyberga/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ deviceId: 'mac' }),
    })
  }

  expect((await post({})).status).toBe(403)
  expect((await post({ sessionId: 'login', agentRun: 'run' })).status).toBe(403)
  expect((await post({ sessionId: 'login' }, false)).ok).toBe(false)
  expect(opened).toEqual([])
  expect(await (await post({ sessionId: 'login' })).json()).toEqual({
    conversationId: 'skyberga',
    savedHelp: 1,
  })
  expect(opened).toEqual([scope])
})
