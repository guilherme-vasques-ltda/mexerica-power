import { describe, expect, test } from 'bun:test'

import { consumeAnnounced } from './approval-consume'
import { cardSignature } from './approval-policy'

import type { CardFacts, ChatBridge } from './chat'

const CARD: CardFacts = {
  waitId: 'wait-1',
  toolCallId: 'call-1',
  approvalId: 'openab:wait-1',
  tool: 'Read',
  title: 'read',
  input: { file_path: 'src/a.ts' },
}
const OWNER = { userId: 'person', sessionId: 'conv-1' }
const ANNOUNCED = { waitId: 'wait-1', toolCallId: 'call-1', signature: cardSignature(CARD) }

function chat(
  overrides: { cards?: CardFacts[]; found?: string | null; owner?: typeof OWNER } = {},
) {
  const resolved: string[] = []
  const cards = overrides.cards ?? [CARD]
  let decided = false
  const decide = (waitId: string) => {
    resolved.push(waitId)
    if (decided) return Promise.resolve(false)
    decided = true

    return Promise.resolve(true)
  }
  const bridge: Pick<ChatBridge, 'waiting' | 'find' | 'allowOnce' | 'denyOnce'> = {
    waiting: () =>
      Promise.resolve({
        count: cards.length,
        ids: cards.map((card) => card.waitId),
        card: cards.length === 1 ? (cards[0] ?? null) : null,
      }),
    find: () =>
      Promise.resolve(
        overrides.found === null
          ? null
          : { waitId: overrides.found ?? 'wait-1', ...(overrides.owner ?? OWNER) },
      ),
    allowOnce: decide,
    denyOnce: (waitId) => decide(`deny ${waitId}`),
  }

  return { bridge, resolved }
}

describe('consuming the announced card', () => {
  test('the same wait with the same card is allowed once, by its wait id', async () => {
    const { bridge, resolved } = chat()

    expect(await consumeAnnounced(bridge, ANNOUNCED, OWNER)).toBe('allowed')
    expect(resolved).toEqual(['wait-1'])
  })

  test('a no refuses the same wait once, by its wait id, and allows nothing', async () => {
    const { bridge, resolved } = chat()

    expect(await consumeAnnounced(bridge, ANNOUNCED, OWNER, 'deny')).toBe('denied')
    expect(resolved).toEqual(['deny wait-1'])
  })

  test('another wait, another tool, another title, another input or a second card changes it and decides nothing', async () => {
    for (const cards of [
      [{ ...CARD, waitId: 'wait-2', approvalId: 'openab:wait-2' }],
      [{ ...CARD, input: { file_path: 'src/b.ts' } }],
      [{ ...CARD, tool: 'Write' }],
      [{ ...CARD, title: 'write' }],
      [CARD, { ...CARD, toolCallId: 'call-2' }],
      [],
    ]) {
      const { bridge, resolved } = chat({ cards })

      expect(await consumeAnnounced(bridge, ANNOUNCED, OWNER)).toBe('changed')
      expect(await consumeAnnounced(bridge, ANNOUNCED, OWNER, 'deny')).toBe('changed')
      expect(resolved).toEqual([])
    }
  })

  test('a card swapped between the check and the decision, same tool call, is not allowed', async () => {
    const { bridge, resolved } = chat({ found: 'wait-2' })

    expect(await consumeAnnounced(bridge, ANNOUNCED, OWNER)).toBe('changed')
    expect(resolved).toEqual([])
  })

  test('a wait gone, or of someone else, decides nothing', async () => {
    for (const overrides of [
      { found: null },
      { owner: { userId: 'other', sessionId: 'conv-1' } },
    ]) {
      const { bridge, resolved } = chat(overrides)

      expect(await consumeAnnounced(bridge, ANNOUNCED, OWNER)).toBe('changed')
      expect(resolved).toEqual([])
    }
  })

  test('two decisions at once: one wins, the other reads changed', async () => {
    const { bridge } = chat()
    const results = await Promise.all([
      consumeAnnounced(bridge, ANNOUNCED, OWNER),
      consumeAnnounced(bridge, ANNOUNCED, OWNER),
    ])

    expect(results.sort()).toEqual(['allowed', 'changed'])
  })
})
