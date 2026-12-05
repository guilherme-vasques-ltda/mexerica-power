import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { mintPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'

import { callTurnHolds, turnAuthorized } from './live-turn'
import {
  currentRuntimeCaller,
  mintedSinceMove,
  runtimeCallerOf,
  runtimeCallerScope,
} from './runtime-caller'

import type { TurnFacts } from './live-turn'
import type { RuntimeCaller } from './runtime-caller'

const path = '/agent-sessions/bot-1/teams/team-1/mcp-tools'
const ctx = { userId: 'user-ana', teamId: 'team-1', sessionId: 'bot-1', turnKey: 'turn-2' }
const typed = { source: 'nuphos', sender: { type: 'user', id: 'user-ana' } }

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

  test('is known only inside that request', async () => {
    const app = new Hono()
    const seen: (string | null)[] = []

    app.use('/agent-sessions/*', runtimeCallerScope)
    app.post('/agent-sessions/:sid/teams/:tid/mcp-tools', (c) => {
      seen.push(currentRuntimeCaller()?.userId ?? null)

      return c.json({})
    })
    await app.request(path, { method: 'POST', headers: { Authorization: await mint() } })
    await app.request(path, { method: 'POST', headers: { Authorization: 'Bearer cli-token' } })

    expect(seen).toEqual(['user-ana', null])
    expect(currentRuntimeCaller()).toBeNull()
  })

  test('refuses a token from the second of a move or before it', () => {
    expect(mintedSinceMove(101, new Date(100_999))).toBe(true)
    expect(mintedSinceMove(100, new Date(100_000))).toBe(false)
    expect(mintedSinceMove(100, new Date(100_999))).toBe(false)
    expect(mintedSinceMove(99, new Date(100_000))).toBe(false)
    expect(mintedSinceMove(99, undefined)).toBe(true)
  })
})

describe('the turn a runtime token may act in', () => {
  const caller: RuntimeCaller = {
    userId: 'user-ana',
    sessionId: 'bot-1',
    teamId: 'team-1',
    jti: 'token-2',
    mintedAt: 1_000,
  }
  const facts: TurnFacts = {
    caller,
    conversation: { activeTurnKey: 'turn-2' },
    mark: { messageId: 'm2', turnKey: 'turn-2', jti: 'token-2' },
    last: { messageId: 'm2', metadata: typed },
  }

  test('is the turn its token was minted for, while it answers the person’s newest message', () => {
    expect(turnAuthorized(ctx, facts)).toBe(true)
  })

  test('an earlier turn’s token never rides a later message of the person', () => {
    expect(turnAuthorized(ctx, { ...facts, caller: { ...caller, jti: 'token-1' } })).toBe(false)
    expect(turnAuthorized({ ...ctx, turnKey: 'turn-1' }, facts)).toBe(false)
  })

  test('a new message not yet tied to a turn, or a turn no longer active, is refused', () => {
    expect(turnAuthorized(ctx, { ...facts, mark: { messageId: 'm3' } })).toBe(false)
    expect(turnAuthorized(ctx, { ...facts, last: { messageId: 'm3', metadata: typed } })).toBe(
      false,
    )
    expect(turnAuthorized(ctx, { ...facts, conversation: { activeTurnKey: 'turn-3' } })).toBe(false)
    expect(turnAuthorized(ctx, { ...facts, conversation: {} })).toBe(false)
    expect(turnAuthorized(ctx, { ...facts, conversation: null })).toBe(false)
  })

  test('a runtime the conversation moved away from, or someone else, is refused', () => {
    expect(
      turnAuthorized(ctx, {
        ...facts,
        conversation: { activeTurnKey: 'turn-2', movedAt: new Date(1_000_000) },
      }),
    ).toBe(false)
    expect(turnAuthorized(ctx, { ...facts, caller: { ...caller, userId: 'user-bia' } })).toBe(false)
    expect(turnAuthorized(ctx, { ...facts, caller: null })).toBe(false)
  })
})

describe('the turn a device call was sent from, checked again from any replica', () => {
  const turn = {
    userId: 'user-ana',
    sessionId: 'bot-1',
    teamId: 'team-1',
    turnKey: 'turn-2',
    jti: 'token-2',
    mintedAt: 1_000,
    messageId: 'm2',
  }
  const facts = {
    conversation: { activeTurnKey: 'turn-2' },
    mark: { messageId: 'm2', turnKey: 'turn-2', jti: 'token-2' },
    last: { messageId: 'm2', metadata: typed },
  }

  test('holds while the same turn, token and message are still tied and active', () => {
    expect(callTurnHolds(turn, facts)).toBe(true)
  })

  test('a newer turn, a new message, a mark tied again or a moved runtime no longer holds', () => {
    expect(callTurnHolds(turn, { ...facts, conversation: { activeTurnKey: 'turn-3' } })).toBe(false)
    expect(callTurnHolds(turn, { ...facts, mark: { messageId: 'm3' } })).toBe(false)
    expect(
      callTurnHolds(turn, {
        ...facts,
        mark: { messageId: 'm3', turnKey: 'turn-2', jti: 'token-2' },
        last: { messageId: 'm3', metadata: typed },
      }),
    ).toBe(false)
    expect(
      callTurnHolds(turn, {
        ...facts,
        mark: { messageId: 'm2', turnKey: 'turn-2', jti: 'token-9' },
      }),
    ).toBe(false)
    expect(
      callTurnHolds(turn, {
        ...facts,
        conversation: { activeTurnKey: 'turn-2', movedAt: new Date(1_000_000) },
      }),
    ).toBe(false)
    expect(callTurnHolds(turn, { ...facts, conversation: null })).toBe(false)
  })
})
