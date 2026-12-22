// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'

import { serializeMessageDoc } from './errors'
import { createBotChatPlanRoutes } from './routes-bot-chat-plan'

import type { AgentConversation } from '@/lib/agent/db'
import type { AuthVariables } from '@/middleware/auth'

const chat = { sessionId: 'chat-1', userId: 'user-ana', kind: 'channel' } as AgentConversation
const plan = {
  state: 'live' as const,
  items: [{ content: 'Ler o contrato', status: 'pending' as const }],
}

function build(
  options: { team?: string; found?: AgentConversation | null; token?: boolean; run?: boolean } = {},
) {
  const seen: unknown[][] = []
  const app = new Hono<{ Variables: AuthVariables }>()

  app.use('*', async (c, next) => {
    c.set('userId', 'user-ana')
    if (options.token) c.set('cliToken', { kind: 'personal' } as AuthVariables['cliToken'])
    if (options.run) c.set('agentRun', {} as AuthVariables['agentRun'])
    await next()
  })
  app.route(
    '/',
    createBotChatPlanRoutes({
      resolveTeam: () => Promise.resolve('team' in options ? options.team : 'team-1'),
      readable: (...args) => {
        seen.push(args)

        return Promise.resolve(options.found === undefined ? chat : options.found)
      },
      plan: (target, viewer) => {
        seen.push([target.sessionId, viewer])

        return Promise.resolve(plan)
      },
    }),
  )
  app.onError(errorHandler)

  return { app, seen }
}

const read = (app: Hono<{ Variables: AuthVariables }>) =>
  app.request('/conversations/chat-1/bot-plan')

describe('GET /conversations/:chat/bot-plan', () => {
  test('gives the plan of the signed-in owner and nothing else, uncached', async () => {
    const { app, seen } = build()
    const res = await read(app)

    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(await res.json()).toEqual({ plan })
    expect(seen).toEqual([
      ['chat-1', 'user-ana', 'team-1'],
      ['chat-1', 'user-ana'],
    ])
  })

  test('a Bot token, a CLI token or an agent run never reads it', async () => {
    for (const options of [{ token: true }, { run: true }]) {
      const { app, seen } = build(options)

      expect((await read(app)).status).toBe(403)
      expect(seen).toEqual([])
    }
  })

  test('a viewer outside the workspace, or a chat that is not readable or not a channel, gets no plan', async () => {
    expect((await read(build({ team: undefined }).app)).status).toBe(403)
    expect((await read(build({ found: null }).app)).status).toBe(404)
    expect(
      (await read(build({ found: { ...chat, kind: undefined } as AgentConversation }).app)).status,
    ).toBe(404)
  })
})

describe('the stamp that ties a Bot reply to its turn', () => {
  test('is never sent to the client with the message', () => {
    const stamped = {
      messageId: 'post-1',
      role: 'user' as const,
      parts: [{ type: 'text', text: 'Pronto.' }],
      botReplyTurn: { botSessionId: 'bot-1', turnKey: 'turn-1', openingIds: ['notice-1'] },
    }
    const sent = JSON.stringify(serializeMessageDoc(stamped))

    expect(sent).not.toContain('botReplyTurn')
    expect(sent).not.toContain('turn-1')
    expect(sent).not.toContain('notice-1')
  })

  test('the answer carries the post and the steps only', async () => {
    const ended = { state: 'ended' as const, items: plan.items, after: 'post-1' }
    const { app } = build()
    const custom = new Hono<{ Variables: AuthVariables }>()

    custom.use('*', async (c, next) => {
      c.set('userId', 'user-ana')
      await next()
    })
    custom.route(
      '/',
      createBotChatPlanRoutes({
        resolveTeam: () => Promise.resolve('team-1'),
        readable: () => Promise.resolve(chat),
        plan: () => Promise.resolve(ended),
      }),
    )
    expect(app).toBeDefined()
    expect(await (await read(custom)).json()).toEqual({ plan: ended })
  })
})
