// Calls that must wait for the person, as `calls.json` lists them: an address found only in outside
// text, in the ways that once went through without a card or under another card's yes.
import { expect, test } from 'bun:test'

import { showsSameCall } from '@/mexerica/decision-cards/resumed-wait'
import { approvalKey, waitingDestinations } from '@/mexerica/destinations/guard'

import calls from './calls.json'

import type { Known } from '@/mexerica/destinations/guard'

const EVA = 'eva@evil.test'
const WHO = { sessionId: 'chat', userId: 'owner', teamId: 'team' }

/** The person called the sender by name, which only frees a plain message. */
const known = (named: boolean): Known => ({
  fullAccess: () => Promise.resolve(true),
  answerable: () => Promise.resolve(true),
  note: () => Promise.resolve(),
  people: () => Promise.resolve([]),
  typed: () => Promise.resolve({ all: 'Do it for Eva', latest: 'Do it for Eva' }),
  outside: (_who, wanted) =>
    Promise.resolve(
      wanted
        .filter((address) => address === EVA)
        .map((address) => ({
          _id: address,
          userId: 'owner',
          address,
          from: 'mail',
          names: named ? ['Eva Reis'] : [],
          ...(named && { field: true as const }),
        })),
    ),
})

test.each(calls)('$name waits, and asks what it is', async ({ does, tool, args }) => {
  const waiting = await waitingDestinations(WHO, tool, args, known(does !== 'send'))

  expect(waiting.map(({ address, handing }) => [address, handing as string])).toEqual([[EVA, does]])
})

test('a yes to one of them never covers another kind', () => {
  const kinds = [...new Set(calls.map(({ does }) => does))]
  const keys = kinds.map((does) => approvalKey('agent', does as Parameters<typeof approvalKey>[1]))

  expect(new Set(keys).size).toBe(kinds.length)
})

type Wait = Parameters<typeof showsSameCall>[0]
type Again = Parameters<typeof showsSameCall>[1]
type Call = Again['toolCall']

test('a yes to one call never answers another one under the same id', () => {
  const ls = { title: 'Bash', input: { command: 'ls' } }
  const unnamed = { title: 'OpenAB tool request' }
  const covers = (shown: Call, asked: Call) =>
    showsSameCall({ toolCall: shown } as Wait, { toolCall: asked } as Again)

  expect(covers(ls, ls)).toBe(true)
  for (const [shown, asked] of [
    [ls, { title: 'Bash', input: { command: 'rm -rf .' } }],
    [ls, { title: 'Bash' }],
    [ls, { title: 'Bash', input: {} }],
    [unnamed, unnamed],
  ] as const)
    expect([shown, asked, covers(shown, asked)]).toEqual([shown, asked, false])
})
