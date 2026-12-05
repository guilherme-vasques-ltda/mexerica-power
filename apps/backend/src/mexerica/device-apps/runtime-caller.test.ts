import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { mintPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'

import {
  isRuntimeCall,
  mintedSinceMove,
  runtimeCallerOf,
  runtimeCallerScope,
} from './runtime-caller'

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

/** Each tool call the runtime makes with the token, against when the conversation last moved. */
async function calls(authorization: string, movedAt: () => Date | undefined, times = 1) {
  const app = new Hono()
  const seen: boolean[] = []

  app.use('/agent-sessions/*', runtimeCallerScope)
  app.post('/agent-sessions/:sid/teams/:tid/mcp-tools', async (c) => {
    const moved = () => Promise.resolve(movedAt())

    seen.push(
      await isRuntimeCall(ctx, moved),
      await isRuntimeCall({ ...ctx, userId: 'user-bia' }, moved),
    )

    return c.json({})
  })
  for (let i = 0; i < times; i++)
    await app.request(path, { method: 'POST', headers: { Authorization: authorization } })

  return seen
}

describe('the runtime calling the bot tools', () => {
  test('is the turn token the app chat minted for the person', async () => {
    expect(runtimeCallerOf(path, await mint())).toMatchObject({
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
    expect(await calls(await mint(), () => undefined)).toEqual([true, false])
    expect(await calls('Bearer cli-token', () => undefined)).toEqual([false, false])
    expect(await isRuntimeCall(ctx, () => Promise.resolve(undefined))).toBe(false)
  })

  test('keeps working turn after turn on the same runtime, and stops once it moved away', async () => {
    const token = await mint()
    const before = new Date(Date.now() - 60_000)
    const after = new Date(Date.now() + 60_000)

    expect(await calls(token, () => before, 2)).toEqual([true, false, true, false])
    expect(await calls(token, () => after)).toEqual([false, false])
    expect(mintedSinceMove(101, new Date(100_999))).toBe(true)
    expect(mintedSinceMove(100, new Date(100_000))).toBe(false)
    expect(mintedSinceMove(100, new Date(100_999))).toBe(false)
    expect(mintedSinceMove(99, new Date(100_000))).toBe(false)
  })
})
