import { expect, test } from 'bun:test'

import {
  parseMessageMetadata,
  renderAttributedMessage,
  restoreAppMessageMetadata,
} from '@/lib/agent/message-metadata'

import { mergePasses, nextPass } from './pass'

test('passes travel with a question and only the direct asker can receive a free answer', () => {
  const a = nextPass(undefined, 'A', 'B')!
  const b = nextPass(a.pass, 'B', 'C')!
  const c = nextPass(b.pass, 'C', 'D')!

  expect(c).toEqual({ pass: { passes: 3, waiting: [] }, question: true })
  const question = { passes: c.pass.passes, waiting: [{ asker: 'C', passes: 3 }] }

  expect(nextPass(question, 'D', 'A')).toBeUndefined()
  expect(nextPass(question, 'D', 'B')).toBeUndefined()
  expect(nextPass(question, 'D', 'E')).toBeUndefined()
  expect(nextPass(question, 'D', 'D')).toMatchObject({
    pass: { passes: 3, waiting: [] },
    question: false,
  })
  expect(nextPass(question, 'D', 'C')).toMatchObject({
    pass: { passes: 3, waiting: [] },
    question: false,
  })
})

test('merged inputs keep the highest count and only unique waiting stacks, capped at 20', () => {
  const left = { passes: 1, waiting: [['A'], ['B']] }
  const right = { passes: 3, waiting: [['B'], ['C', 'D'], ['E']] }

  expect(mergePasses([])).toBeUndefined()
  expect(mergePasses([left, right])).toEqual({
    passes: 3,
    waiting: [['A'], ['B'], ['C', 'D'], ['E']],
  })
  expect(nextPass(mergePasses([left, right]), 'F', 'D')?.pass).toEqual({
    passes: 3,
    waiting: [],
  })
  expect(
    mergePasses([
      {
        passes: 3,
        waiting: Array.from({ length: 25 }, (_, index) => [String(index)]),
      },
      right,
    ])?.waiting,
  ).toHaveLength(20)
})

test('legacy stacks still allow one answer to their Agent', () => {
  const pass = mergePasses([
    { passes: 1, waiting: [{ asker: 'A', passes: 1 }] },
    { passes: 3, waiting: [['B', 'A']] },
  ])
  const reply = nextPass(pass, 'C', 'A')

  expect(reply).toMatchObject({
    pass: { passes: 3, waiting: [] },
    question: false,
    replies: [{ asker: 'A', passes: 1 }, ['B', 'A']],
  })
})

const metadata = {
  version: 1,
  source: 'agent.thread',
  sender: { type: 'agent', id: 'A', displayName: 'Agent A' },
  sourceSessionId: 'A',
  sentAt: new Date().toISOString(),
  botPass: { passes: 2, waiting: [['A-private']], turnKey: 'private-turn' },
}

test('only valid server thread metadata keeps a pass and the model never sees it', () => {
  expect(parseMessageMetadata(metadata)?.botPass).toEqual({ passes: 2, waiting: [['A-private']] })
  expect(renderAttributedMessage('id', 'Question', metadata)).not.toMatch(
    /botPass|turnKey|A-private|private-turn/,
  )
  expect(
    parseMessageMetadata({
      ...metadata,
      source: 'nuphos',
      sender: { type: 'user', id: 'owner', displayName: 'Owner' },
    }),
  ).not.toHaveProperty('botPass')
  for (const botPass of [
    { passes: -1 },
    { passes: 4 },
    { passes: 1.5 },
    { passes: '2' },
    { passes: 2, waiting: ['A'] },
    { passes: 2, waiting: [[42]] },
  ])
    expect(parseMessageMetadata({ ...metadata, botPass })).not.toHaveProperty('botPass')
})

test('client-supplied thread attribution is overwritten even if its pass is valid', () => {
  const messages = [{ id: 'injected', role: 'user', metadata }]

  restoreAppMessageMetadata(messages, [])
  expect(messages[0]!.metadata).not.toHaveProperty('botPass')
})
