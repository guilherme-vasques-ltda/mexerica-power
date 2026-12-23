import { describe, expect, test } from 'bun:test'

import { partsOf, readOut } from '@/mexerica/voice/relay/reading'

import { askAccessCard, askChatCardOutcome } from './access-card'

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
        waitId: expect.stringContaining('nuphos-'),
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

describe('a command’s card in a live call', () => {
  test('keeps the command as all there is to read, so a call has to say it before a yes', async () => {
    const line = 'Allow on MacBook: ls ~/Documents/reports then open summary'
    const { deps, registered } = harness({ status: 'unanswered', payload: {}, cardText: '' })

    await askChatCardOutcome(
      ctx,
      { toolName: 'local_terminal', line, deviceId: 'mac-b', access: 'command' },
      deps,
    )
    expect(registered).toEqual([
      expect.objectContaining({ kind: 'agent-permission', toolCall: { title: line } }),
    ])
    const [part] = await partsOf(line, [])

    expect(readOut('May I run a command on your MacBook?', part?.judged ?? '')).toBe(false)
    expect(
      readOut(
        'Allow on MacBook: ls Documents reports then open summary. Yes or no?',
        part?.judged ?? '',
      ),
    ).toBe(true)
  })
})

describe('computer access card replay (MEP-393 round 3)', () => {
  test('a new question waits for a new answer even if the old result remains in the runtime', async () => {
    // Mirrors the runtime store: registering an existing id returns it with its decision.
    const store = new Map<string, { decision?: string }>()
    const outcomes = [
      { status: 'decided' as const, decision: { payload: { decision: 'approved' } } },
      { status: 'unanswered' as const, payload: {}, cardText: 'timed out' },
    ]
    const deps: AccessCardDeps = {
      publish: async () => {},
      register: async ({ waitId }) => {
        if (!store.has(waitId)) store.set(waitId, {})

        return store.get(waitId) ?? {}
      },
      awaitDecision: async () => outcomes.shift() ?? outcomes[0]!,
      timeoutMs: 1_000,
    }
    const ask = () =>
      askAccessCard(
        { ctx, deviceId: 'mac-b', kind: 'apps', toolLabel: 'Computer Use', label: 'MacBook' },
        deps,
      )

    expect(await ask()).toBe(true)
    // Switching off / stopping between the questions must not resurrect the old yes.
    expect(await ask()).toBe(false)
    const ids = [...store.keys()]

    expect(ids).toHaveLength(2)
    expect(ids.every((id) => id.startsWith('nuphos-'))).toBe(true)
  })
})
