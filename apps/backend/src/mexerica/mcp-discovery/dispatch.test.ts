import { expect, test } from 'bun:test'

import { dispatchCatalogTool } from './dispatch'

import type { CatalogTarget } from './handoff'

const target: CatalogTarget = {
  server: 'Library',
  tool: 'lookup',
  args: ['query'],
  description: 'Find books',
  serverId: 'fixture-server',
  connectionRevision: 'server-initial',
  toolVersion: 'tool-initial',
}
const example = () => ({
  state: {
    ownerId: 'fixture-owner',
    sessionId: 'fixture-session',
    teamId: 'fixture-team',
    actorId: 'fixture-owner',
    turnId: 'fixture-turn',
    executionId: 'fixture-execution',
    mode: 'automatic',
    readRevision: 'read-marker',
    policyRevision: 'policy-initial',
    target,
    fields: new Map([['query', 'string']] as const),
  },
  bytes: Buffer.from('{"query":"book"}'),
  sent: [] as string[],
})

test('a consumed rejection and approval outage never dispatch', async () => {
  for (const choice of ['reject', undefined] as const) {
    const { state, bytes, sent } = example()
    const result = await dispatchCatalogTool(target, bytes, {
      live: () => Promise.resolve(state),
      approve: () => Promise.resolve(choice),
      send: (_live, json) => {
        sent.push(json)

        return Promise.resolve({ content: [] })
      },
    })

    expect(result.isError).toBe(true)
    expect(sent).toEqual([])
  }
})

test('approves exactly the arguments that are sent, and does not send on changed policy', async () => {
  for (const change of [false, true]) {
    const { state, bytes, sent } = example()
    const cards: unknown[] = []
    const result = await dispatchCatalogTool(target, bytes, {
      live: () => Promise.resolve({ ...state }),
      approve: (card) => {
        cards.push(card.arguments)
        if (change) state.policyRevision = 'changed'

        return Promise.resolve('allow')
      },
      send: (_live, json) => {
        sent.push(json)

        return Promise.resolve({ content: [] })
      },
    })

    expect(cards).toEqual([{ query: 'book' }])
    expect(result.isError).toBe(change ? true : undefined)
    expect(sent).toEqual(change ? [] : ['{"query":"book"}'])
  }
})

test('the actual receipt checks the exact policy and target before accepting', async () => {
  const { state, bytes, sent } = example()
  const result = await dispatchCatalogTool(target, bytes, {
    live: () => Promise.resolve({ ...state }),
    approve: async (_, stillCurrent) => {
      expect(await stillCurrent()).toBe(true)
      state.policyRevision = 'closed'
      expect(await stillCurrent()).toBe(false)

      return 'reject' as const
    },
    send: async () => {
      throw new Error('not approved')
    },
  })

  expect(result.isError).toBe(true)
  expect(sent).toEqual([])
})
