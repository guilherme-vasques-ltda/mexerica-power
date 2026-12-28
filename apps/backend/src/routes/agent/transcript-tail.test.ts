import { beforeEach, expect, test } from 'bun:test'

import { useAgentDb } from '@/lib/test/doubles/agent-db'

import { transcriptTailFrame } from './errors'

import type { AgentMessage } from '@/lib/agent/db'

const at = (index: number, role: 'user' | 'assistant') =>
  ({
    sessionId: 's',
    userId: 'u',
    messageId: `m${String(index)}`,
    index,
    role,
    parts: [{ type: 'text', text: `m${String(index)}` }],
    createdAt: new Date('2026-11-17T00:00:00.000Z'),
  }) as unknown as AgentMessage
let stored: AgentMessage[] = []
/** The `tail` of each read. */
let reads: (number | undefined)[] = []

const window = (tail = Infinity, beforeIndex = Infinity) =>
  stored.filter((m) => m.index < beforeIndex).slice(-tail)

useAgentDb({
  getConversationMessages: async (_session, _user, options) => {
    reads.push(options?.tail)

    return window(options?.tail, options?.beforeIndex)
  },
})

beforeEach(() => {
  stored = []
  reads = []
})

const { storedTranscriptTail } = await import('./transcript-tail')

test('a message stored after the turn, before its tail is read, does not move the frame', async () => {
  // The turn's input (8), stored when it started, and its reply (9).
  stored = Array.from({ length: 10 }, (_, index) => at(index, index % 2 ? 'assistant' : 'user'))
  const turn = { count: 10, lastIndex: 9 }
  const frame = await storedTranscriptTail('s', 'u', undefined, turn, 1)

  expect(frame).toMatchObject({ messagesFirstIndex: 8 })
  // A teammate's message in a shared chat, or a steered one, lands right after the reply.
  stored.push(at(10, 'user'))
  expect(await storedTranscriptTail('s', 'u', undefined, turn, 1)).toEqual(frame)
})

// Roles oldest first, `u` a person and `a` a Bot; the last `added` are the turn's own.
const alternating = (length: number) => 'ua'.repeat(length / 2)

test.each([
  { name: 'an empty chat', roles: '', added: 1, reads: [11] },
  { name: 'only the reply', roles: 'a', added: 1, reads: [11] },
  { name: 'a first exchange', roles: 'ua', added: 1, reads: [11] },
  { name: 'exactly the first window', roles: `u${'a'.repeat(10)}`, added: 1, reads: [11] },
  { name: 'a long chat', roles: alternating(400), added: 1, reads: [11] },
  { name: '9 Bot messages in a row', roles: `uu${'a'.repeat(10)}`, added: 1, reads: [11] },
  { name: '10 in a row', roles: `uu${'a'.repeat(11)}`, added: 1, reads: [11, 201] },
  { name: '150 in a row', roles: `uu${'a'.repeat(151)}`, added: 1, reads: [11, 201] },
  { name: '250 in a row', roles: `uu${'a'.repeat(251)}`, added: 1, reads: [11, 201] },
  { name: 'no person, short', roles: 'a'.repeat(6), added: 1, reads: [11] },
  { name: 'no person, long', roles: 'a'.repeat(300), added: 1, reads: [11, 201] },
  { name: 'many added', roles: alternating(400) + 'ua'.repeat(30), added: 60, reads: [70] },
  // A person's message among the turn's own is not its input.
  {
    name: 'steered after a long Bot run',
    roles: `u${'a'.repeat(30)}uaua`,
    added: 4,
    reads: [14, 204],
  },
  // Messages deleted after the turn was stored.
  { name: 'fewer stored than added', roles: 'uaua', added: 5, reads: [15] },
])('the frame is the one a 200-message window gives: $name', async ({ roles, added, ...want }) => {
  // Racing persists leave holes in the index sequence.
  stored = Array.from(roles, (role, position) =>
    at(position * 3, role === 'u' ? 'user' : 'assistant'),
  )
  const count = Math.max(stored.length, added)
  const lastIndex = stored.at(-1)?.index ?? 0
  const whole = window(added + 200, lastIndex + 1)

  stored.push(at(lastIndex + 1, 'user'))

  expect(await storedTranscriptTail('s', 'u', undefined, { count, lastIndex }, added)).toEqual(
    transcriptTailFrame(whole, count - added, count - whole.length),
  )
  expect(reads).toEqual([...want.reads])
})
