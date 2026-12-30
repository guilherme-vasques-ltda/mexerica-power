import { describe, expect, test } from 'bun:test'

import { ownerDmTurn } from './owner-dm-turn'

import type { Grant } from '@/mexerica/notebooks/access'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const ctx = {
  userId: 'u',
  teamId: 't',
  sessionId: 'bot',
  turnKey: 'k',
  turnOrigin: 'trigger',
} as PreviewToolContext

const botGrant = {
  userId: 'u',
  teamId: 't',
  sessionId: 'bot',
  scope: 'bot',
  owner: true,
  source: { sessionId: 'dm', messageId: 'post', turnKey: 'k', streamId: 's' },
} as Grant

const withGrant = (grant: Partial<Grant> | undefined) => async () => grant as Grant | undefined

describe('ownerDmTurn', () => {
  test('the owner’s verified post in their private chat with the Bot', async () => {
    expect(await ownerDmTurn(ctx, withGrant(botGrant))).toBe(true)
  })

  test('an ordinary Agent, which the server resolves as a specialist', async () => {
    const agent: PreviewToolContext = { ...ctx, bergaRole: 'specialist' }

    expect(await ownerDmTurn(agent, withGrant(botGrant))).toBe(true)
    expect(await ownerDmTurn(agent, withGrant(undefined))).toBe(false)
    expect(await ownerDmTurn(agent, withGrant({ ...botGrant, scope: 'channel' }))).toBe(false)
  })

  test('only a channel trigger with a turn key, never the Berga', async () => {
    const grant = withGrant(botGrant)

    expect(await ownerDmTurn({ ...ctx, turnOrigin: 'user' }, grant)).toBe(false)
    expect(await ownerDmTurn({ ...ctx, turnKey: undefined }, grant)).toBe(false)
    expect(await ownerDmTurn({ ...ctx, bergaRole: 'leader' }, grant)).toBe(false)
  })

  test('no grant, a group room, another owner or a stale turn is not the owner’s', async () => {
    const cases: (Partial<Grant> | undefined)[] = [
      undefined,
      { ...botGrant, scope: 'channel' },
      { ...botGrant, owner: false },
      { ...botGrant, userId: 'other' },
      { ...botGrant, teamId: 'other' },
      { ...botGrant, sessionId: 'other' },
      { ...botGrant, source: undefined },
      { ...botGrant, source: { ...botGrant.source!, sessionId: 'bot' } },
      { ...botGrant, source: { ...botGrant.source!, turnKey: 'old' } },
    ]

    for (const grant of cases) expect(await ownerDmTurn(ctx, withGrant(grant))).toBe(false)
  })

  test('a failing lookup is not the owner’s', async () => {
    const failing = async (): Promise<Grant | undefined> => {
      throw new Error('db down')
    }

    expect(await ownerDmTurn(ctx, failing)).toBe(false)
  })
})
