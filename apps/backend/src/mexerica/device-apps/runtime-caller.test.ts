import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { mintPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'

import { isRuntimeCall, runtimeCallerOf, runtimeCallerScope } from './runtime-caller'

const path = '/agent-sessions/bot-1/teams/team-1/mcp-tools'
const ctx = { userId: 'user-ana', teamId: 'team-1', sessionId: 'bot-1', locale: 'pt-BR' }

const mint = (extra: Partial<Parameters<typeof mintPreviewMcpToken>[0]> = {}) =>
  mintPreviewMcpToken({
    userId: 'user-ana',
    sessionId: 'bot-1',
    teamId: 'team-1',
    apiOrigin: 'http://localhost',
    humanTurn: true,
    ...extra,
  }).then((token) => `Bearer ${token}`)

describe('the runtime calling the bot tools', () => {
  test('is the turn token the app chat minted for the person', async () => {
    expect(runtimeCallerOf(path, await mint())).toEqual({
      userId: 'user-ana',
      sessionId: 'bot-1',
      teamId: 'team-1',
    })
  })

  test('is not a token from another turn kind, conversation, team or delegation', async () => {
    for (const authorization of [
      undefined,
      'Bearer not-a-token',
      await mint({ humanTurn: false }),
      await mint({ sessionId: 'bot-2' }),
      await mint({ teamId: 'team-2' }),
      await mint({ actor: 'session:parent' }),
    ])
      expect(runtimeCallerOf(path, authorization)).toBeNull()
    expect(runtimeCallerOf('/agent-sessions/bot-1/teams/team-1/mcp', await mint())).toBeNull()
  })

  test('reaches the tool only inside that request, for the same person and conversation', async () => {
    const app = new Hono()
    const seen: boolean[] = []

    app.use('/agent-sessions/*', runtimeCallerScope)
    app.post('/agent-sessions/:sid/teams/:tid/mcp-tools', (c) => {
      seen.push(isRuntimeCall(ctx), isRuntimeCall({ ...ctx, userId: 'user-bia' }))

      return c.json({})
    })
    await app.request(path, { method: 'POST', headers: { Authorization: await mint() } })
    await app.request(path, { method: 'POST', headers: { Authorization: 'Bearer cli-token' } })

    expect(seen).toEqual([true, false, false, false])
    expect(isRuntimeCall(ctx)).toBe(false)
  })
})
