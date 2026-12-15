import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { conversationScopeWith } from './gmail-review-scope'

import type { ScopeLookups } from './gmail-review-scope'
import type { AuthVariables } from '@/middleware/auth'

const TEAM = 'a'.repeat(24)
const OTHER = 'b'.repeat(24)
const STRANGER = 'c'.repeat(24)

// The owner belongs to TEAM and OTHER; the conversation lives in TEAM.
const lookups: ScopeLookups = {
  verifiedTeam: async (_c, candidate) =>
    candidate === TEAM || candidate === OTHER ? candidate : undefined,
  conversation: async () => ({ teamId: TEAM, userId: 'owner' }),
  member: async (_user, team) => team === TEAM || team === OTHER,
}

async function scopeFor(query: string) {
  const app = new Hono<{ Variables: AuthVariables }>()

  app.get('/conversations/:sessionId', async (c) =>
    c.json({ scope: await conversationScopeWith(lookups, c, 'owner', 'session-1') }),
  )
  const res = await app.request(`/conversations/session-1${query}`)

  return ((await res.json()) as { scope: unknown }).scope
}

describe('Gmail review conversation scope', () => {
  test("without a team asked for, the conversation's own team", async () => {
    expect(await scopeFor('')).toEqual({ teamId: TEAM, ownerId: 'owner', sessionId: 'session-1' })
  })

  test("the conversation's own team, asked for, is the scope", async () => {
    expect(await scopeFor(`?teamId=${TEAM}`)).toEqual({
      teamId: TEAM,
      ownerId: 'owner',
      sessionId: 'session-1',
    })
  })

  test("a team asked for that is malformed or not the caller's is not found", async () => {
    expect(await scopeFor('?teamId=not-a-team')).toBeNull()
    expect(await scopeFor(`?teamId=${STRANGER}`)).toBeNull()
  })

  test("another team of the caller's is not this conversation's", async () => {
    expect(await scopeFor(`?teamId=${OTHER}`)).toBeNull()
  })

  test('a team asked for but left empty or blank is not found either', async () => {
    expect(await scopeFor('?teamId=')).toBeNull()
    expect(await scopeFor('?teamId=%20%20%20')).toBeNull()
  })
})
