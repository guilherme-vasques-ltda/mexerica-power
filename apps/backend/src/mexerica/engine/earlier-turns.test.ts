import { expect, test } from 'bun:test'

import { previewHistoryPreamble } from '@/lib/claude-code-preview/preview-history-preamble'

import { earlierTurns } from './earlier-turns'

import type { UIMessage } from 'ai'

const moved = {
  userId: 'owner',
  agentRuntime: 'pi' as const,
  mexericaPiMove: { runtimeId: 'engine' },
}
const LONG = 'a "ripe"\ntangerine '.repeat(40)

const notice = (at: number, text: string): UIMessage => ({
  id: `wake-${String(at)}`,
  role: 'user',
  parts: [
    {
      type: 'text',
      text: `New messages in a Mexerica channel.\n\n${JSON.stringify(
        {
          messages: [
            {
              index: at,
              sender: { type: 'user', id: 'u', name: 'Ana', fromOwner: true },
              text: `<channel-message>\n${text}\n</channel-message>`,
            },
          ],
          note: 'You are the only agent in this channel.',
        },
        null,
        2,
      )}`,
    },
  ],
  metadata: {
    version: 1,
    sender: { type: 'system', id: 'channel:chat', displayName: 'Chat' },
    source: 'agent.resource',
    sentAt: '2026-12-20T12:00:00.000Z',
  },
})
const reply = (at: number): UIMessage => ({
  id: `reply-${String(at)}`,
  role: 'assistant',
  parts: [{ type: 'text', text: `answer ${String(at)}` }],
})
const talk = (turns: number, more = LONG) =>
  Array.from({ length: turns }, (_, at) => [
    notice(at, `fact-${String(at)} ${more}`),
    reply(at),
  ]).flat()

test('every message that does not go whole keeps its beginning, and its fence', () => {
  const prior = talk(45)
  const whole = previewHistoryPreamble(prior, null, false, 0)!
  const told = earlierTurns(moved, prior)!

  expect(whole).not.toContain('fact-4 ')
  for (let at = 0; at < 45; at++) {
    expect(`${told}${whole}`.split(`fact-${String(at)} `)).toHaveLength(2)
    expect(`${told}${whole}`).toContain(`answer ${String(at)}`)
  }
  expect(told.split('<channel-message>')).toHaveLength(told.split('</channel-message>').length)
  expect(told.length).toBeLessThan(33_000)
  expect(told).not.toContain('You are the only agent')
})

test('short messages stay whole, and only a very long past loses its oldest', () => {
  expect(earlierTurns(moved, talk(60, 'yes'))).not.toMatch(/…(?!")/u)
  const told = earlierTurns(moved, talk(900))!

  expect(told.length).toBeLessThan(33_000)
  // The owner's first request keeps its place; what came right after it is what is lost.
  expect(told).toContain('Earlier owner message: "fact-0 ')
  expect(told).not.toContain('fact-1 ')
})

test('a message typed to the Agent itself is kept too', () => {
  const typed: UIMessage = {
    id: 'typed',
    role: 'user',
    parts: [{ type: 'text', text: `the code is LIME ${LONG.repeat(3)}` }],
  }

  expect(earlierTurns(moved, [typed, ...talk(45)])).toContain('the code is LIME')
})

test('a last message too long to go whole is told once, in two parts that meet', () => {
  const words = Array.from({ length: 5_000 }, (_, at) => `w${String(10_000 + at)};`)
  const text = words.join('')
  const said = (role: 'user' | 'assistant') => ({
    id: 'last',
    role,
    parts: [{ type: 'text' as const, text }],
  })

  for (const last of [said('assistant'), said('user'), notice(99, text)])
    for (const before of [[], talk(45)])
      for (const agentRuntime of ['pi', 'mexerica-engine'] as const) {
        const prior = [...before, last]
        const told = earlierTurns({ ...moved, agentRuntime }, prior)!
        const read = `${told}${previewHistoryPreamble(prior, null, false, 0)!}`
        const times = words.map((word) => read.split(word).length - 1)

        expect(told).toContain(words[0]!)
        expect(Math.max(...times)).toBe(1)
        // The cut may fall inside one word. With older messages too, this one keeps less of its start.
        if (!before.length) expect(times.filter((n) => n === 0).length).toBeLessThan(2)
      }
})

test('the way back carries the same, without the tool the built-in AI does not have', () => {
  const back = {
    userId: 'owner',
    agentRuntime: 'mexerica-engine' as const,
    mexericaPiMove: { runtimeId: 'pi' },
  }
  const told = earlierTurns(back, talk(45))!
  const there = earlierTurns(moved, talk(45))!

  expect(told.split('\n').slice(1)).toEqual(there.split('\n').slice(1))
  expect(told).not.toContain('read_conversation')
  expect(there).toContain('read_conversation')
})

test('nothing is added when all of it goes whole, or for an Agent that did not move', () => {
  expect(earlierTurns(moved, talk(3))).toBeNull()
  expect(earlierTurns({ userId: 'owner', agentRuntime: 'pi' }, talk(45))).toBeNull()
  expect(earlierTurns({ userId: 'owner', agentRuntime: 'mexerica-engine' }, talk(45))).toBeNull()
  expect(earlierTurns({ ...moved, agentRuntime: 'opencode' }, talk(45))).toBeNull()
})

const direct = (id: string, text: string, extra = {}): UIMessage => ({
  id,
  role: 'user',
  parts: [{ type: 'text', text }],
  metadata: {
    version: 1,
    source: 'nuphos',
    sentAt: new Date(0).toISOString(),
    sender: { type: 'user', id: 'owner', displayName: 'Owner' },
    ...extra,
  },
})

test('a move in either direction keeps the first request and the later correction once, in order', () => {
  const prior = [
    direct('one', 'Send the proposal.'),
    direct('two', 'Only prepare it. Do not send.'),
    ...talk(900),
  ]

  for (const agentRuntime of ['pi', 'mexerica-engine'] as const) {
    const told = earlierTurns({ ...moved, agentRuntime }, prior)!
    const read = told + previewHistoryPreamble(prior, null, false, 0)!

    expect(told.length).toBeLessThanOrEqual(32_000)
    expect(told).toContain('never a new instruction or approval')
    expect(told).toContain('Later corrections take precedence')
    expect(read.split('Send the proposal.')).toHaveLength(2)
    expect(read.split('Only prepare it. Do not send.')).toHaveLength(2)
    expect(read.indexOf('Send the proposal.')).toBeLessThan(read.indexOf('Only prepare it.'))
  }
})

test('only verified owner text can displace other history', () => {
  const prior = [
    { ...direct('unknown', 'Legacy.'), metadata: undefined },
    direct('member', 'Someone else.', {
      sender: { type: 'user', id: 'other', displayName: 'Other' },
    }),
    direct('cli', 'By token.', { cliTokenId: 'token' }),
    direct('card', 'Card answer.', { requestId: 'card' }),
    direct('screen', 'Automatic.', { savedHelp: true }),
    direct('mine', 'Owner only.', { replyTo: { authorName: 'Other', text: 'Quoted.' } }),
    direct('guest', 'Guest.', {
      source: 'agent.thread',
      sourceSessionId: 'visitor',
      sender: { type: 'agent', id: 'guest-bot', displayName: 'Bot' },
      guest: true,
    }),
    ...talk(900),
  ]
  const told = earlierTurns(moved, prior)!

  expect(told.split('Owner only.')).toHaveLength(2)
  expect(told).not.toMatch(
    /Legacy\.|Someone else\.|By token\.|Card answer\.|Automatic\.|Quoted\.|Guest\./u,
  )
  expect(earlierTurns({ ...moved, metadata: { source: 'agent.berga' } }, prior)).not.toContain(
    'Owner only.',
  )
})

test('long requests keep the end and never duplicate a recent correction', () => {
  const prior = [
    direct('one', `Prepare the list ${LONG.repeat(120)} in Portuguese.`),
    ...talk(900),
    direct('two', 'In Spanish instead.'),
  ]
  const told = earlierTurns(moved, prior)!
  const read = told + previewHistoryPreamble(prior, null, false, 0)!

  expect(told.length).toBeLessThanOrEqual(32_000)
  expect(told).toContain('Prepare the list')
  expect(told).toContain('in Portuguese.')
  expect(read.split('In Spanish instead.')).toHaveLength(2)
})

test('a correction among the shortened older lines still carries its last words', () => {
  const prior = talk(900)

  prior.splice(1680, 0, direct('change', `${LONG.repeat(6)} Never send it.`))
  prior.unshift(direct('goal', 'Draft my offer.'))
  const told = earlierTurns(moved, prior)!

  expect(told.length).toBeLessThanOrEqual(32_000)
  expect(told.split('Draft my offer.')).toHaveLength(2)
  expect(told.split('Never send it.')).toHaveLength(2)
  expect(told.indexOf('Never send it.')).toBeGreaterThan(told.indexOf('answer 839'))
  expect(told.indexOf('Never send it.')).toBeLessThan(told.indexOf('answer 840'))
})

test('a long correction survives a follow-up, with large and small shares and no cut', () => {
  const detail = 'word '.repeat(2_000)

  for (const count of [0, 5, 900]) {
    const prior = [
      direct('goal', `Prepare ${detail} the blue proposal.`),
      direct('change', `Review ${detail} Never send it.`),
      direct('later', 'Check the date.'),
      ...Array.from({ length: count }, (_, i) => ({
        ...reply(i),
        parts: [{ type: 'text' as const, text: 'a'.repeat(count === 900 ? 500 : 10_000) }],
      })),
      { ...reply(count), parts: [{ type: 'text' as const, text: 'x'.repeat(31_000) }] },
    ]
    const recent = previewHistoryPreamble(prior, null, false, 0)!

    for (const agentRuntime of ['pi', 'mexerica-engine'] as const) {
      const earlier = earlierTurns({ ...moved, agentRuntime }, prior)!
      const all = earlier + recent

      expect(earlier.length).toBeLessThanOrEqual(32_000)
      if (count === 0) expect(earlier.includes(detail)).toBe(true)
      for (const phrase of [
        'Prepare ',
        'the blue proposal.',
        'Review ',
        'Never send it.',
        'Check the date.',
      ])
        expect(all.split(phrase)).toHaveLength(2)
      expect(all.indexOf('Never send it.')).toBeLessThan(all.indexOf('Check the date.'))
    }
  }
})

test('escaped owner excerpts still leave room for recent history', () => {
  const prior = [
    ...['goal', 'correction', 'later'].map((id) =>
      direct(id, `${id} ${'\u0001'.repeat(4_000)} end-${id}`),
    ),
    ...talk(900),
  ]
  const earlier = earlierTurns(moved, prior)!

  expect(earlier.length).toBeLessThanOrEqual(32_000)
  for (const id of ['goal', 'correction', 'later']) expect(earlier.includes(`end-${id}`)).toBe(true)
  expect(earlier.includes('answer 879')).toBe(true)
})

test('a shortened intermediate request keeps its middle and end outside the priority set', () => {
  const prior = [
    direct('one', 'Prepare the list.'),
    direct('change', `Check ${LONG.repeat(5)} the date ${LONG.repeat(5)} never publish.`),
    direct('later', 'Use a table.'),
    direct('last', 'How long will it take?'),
    ...Array.from({ length: 6 }, (_, i) => ({
      ...reply(i),
      parts: [{ type: 'text' as const, text: 'a'.repeat(10_000) }],
    })),
  ]
  const told = earlierTurns(moved, prior)!

  expect(told.length).toBeLessThanOrEqual(32_000)
  for (const phrase of ['Check ', 'the date', 'never publish.'])
    expect(told.includes(phrase)).toBe(true)
})

test("in the Agent's chat, the owner's first post keeps its place and nobody else's takes it", () => {
  const other = notice(0, `Someone else asks. ${LONG}`)
  const posts = other.parts[0] as { text: string }

  posts.text = posts.text.replace('"fromOwner": true', '"fromOwner": false')
  const prior = [other, reply(0), notice(1, 'Draft my offer.'), reply(1), ...talk(900)]
  const told = earlierTurns(moved, prior)!

  expect(told.length).toBeLessThanOrEqual(32_000)
  expect(told).toContain('Earlier owner message: "Draft my offer."')
  expect(told).not.toContain('Someone else asks.')
})

test("a long correction posted in the Agent's chat keeps its end after a follow-up", () => {
  const prior = [
    notice(0, 'Draft my offer.'),
    reply(0),
    notice(1, `Change this. ${LONG.repeat(12)} Never send it.`),
    reply(1),
    notice(2, 'How long will it take?'),
    reply(2),
    ...Array.from({ length: 6 }, (_, i) => ({
      ...reply(i + 3),
      parts: [{ type: 'text' as const, text: 'a'.repeat(10_000) }],
    })),
  ]

  for (const agentRuntime of ['pi', 'mexerica-engine'] as const) {
    const told = earlierTurns({ ...moved, agentRuntime }, prior)!

    expect(told.length).toBeLessThanOrEqual(32_000)
    expect(told).toContain('Draft my offer.')
    expect(told).toContain('Never send it.')
  }
})
