import { describe, expect, test } from 'bun:test'

import { askAccessCard } from './access-card'

import type { AccessCardDeps } from './access-card'

const ctx = {
  userId: 'actor-b',
  sessionId: 's1',
  conversationOwnerUserId: 'owner-a',
  teamId: 't1',
  locale: 'en',
}

function harness(outcome: Awaited<ReturnType<AccessCardDeps['awaitDecision']>>) {
  const registered: { userId: string; sessionId: string; waitId: string }[] = []
  const deps: AccessCardDeps = {
    publish: async () => {},
    register: async (args) => {
      registered.push(args)
    },
    awaitDecision: async () => outcome,
    timeoutMs: 1_000,
  }

  return { deps, registered }
}

describe('computer access card', () => {
  test('waits for a real answer even in a Full Access shared conversation (MEP-393)', async () => {
    const { deps, registered } = harness({
      status: 'unanswered',
      payload: {},
      cardText: 'timed out',
    })
    const approved = await askAccessCard(
      { ctx, deviceId: 'mac-b', kind: 'apps', toolLabel: 'Computer Use', label: 'MacBook' },
      deps,
    )

    expect(approved).toBe(false)
    // The wait belongs to the actor answering, never to the conversation's owner.
    expect(registered).toEqual([
      expect.objectContaining({
        userId: 'actor-b',
        sessionId: 's1',
        waitId: 'computer-access-mac-b-apps',
        kind: 'authorization-rule',
      }),
    ])
  })

  test('only an approved decision lets the call through', async () => {
    const refused = harness({
      status: 'decided',
      decision: { payload: { decision: 'rejected' } },
    })
    const { deps } = harness({
      status: 'decided',
      decision: { payload: { decision: 'approved' } },
    })

    expect(
      await askAccessCard(
        { ctx, deviceId: 'mac-b', kind: 'screen', toolLabel: 'Computer Use', label: 'MacBook' },
        refused.deps,
      ),
    ).toBe(false)
    expect(
      await askAccessCard(
        { ctx, deviceId: 'mac-b', kind: 'screen', toolLabel: 'Computer Use', label: 'MacBook' },
        deps,
      ),
    ).toBe(true)
  })
})
