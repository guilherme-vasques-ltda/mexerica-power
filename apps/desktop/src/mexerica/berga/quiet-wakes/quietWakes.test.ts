import assert from 'node:assert/strict'
import { test } from 'node:test'

import { quietWakes } from './quietWakes.ts'

import type { Message } from '../../../components/agent/panel/model'
import type { Part } from '../../../components/agent/panel/parts'

const wake = (id: string, bergaWake?: 'quiet' | 'tell'): Message => ({
  id,
  role: 'user',
  parts: [{ type: 'text', text: 'A step changed' }],
  metadata: {
    version: 1,
    sender: { type: 'system', id: 'berga', displayName: 'Berga' },
    source: 'agent.resource',
    sentAt: '2027-01-02T12:00:00.000Z',
    ...(bergaWake ? { bergaWake } : {}),
  },
})
const person: Message = { id: 'p', role: 'user', parts: [{ type: 'text', text: 'Hi' }] }
const reply = (id: string, ...parts: Part[]): Message => ({ id, role: 'assistant', parts })
const text = (value: string, phase?: 'commentary'): Part => ({
  type: 'text',
  text: value,
  ...(phase ? { phase } : {}),
})
const tool = (toolName: string, extra: Record<string, unknown> = {}): Part => ({
  type: 'tool',
  toolCallId: toolName,
  toolName,
  input: {},
  output: 'ok',
  state: 'output-available',
  ...extra,
})
const turnKey: Part = { type: 'data-mexerica-turn', data: { turnKey: 'k' } }
const silent = (n: number) => reply(`a${n}`, tool('Read'), text('(no response)'), turnKey)

const fold = (
  messages: Message[],
  options: { running?: boolean; protected?: string[]; boundary?: string[] } = {},
) => {
  const result = quietWakes(messages, {
    running: options.running ?? false,
    protectedIds: new Set(options.protected),
    boundaryIds: new Set(options.boundary),
  })

  return {
    hidden: [...result.hidden],
    groups: [...result.groups].map(([key, group]) => [key, group.count]),
  }
}
const nothing = { hidden: [], groups: [] }

test('three quiet wakes in a row share one line that counts three', () => {
  const messages = [1, 2, 3].flatMap((n) => [wake(`w${n}`, 'quiet'), silent(n)])

  assert.deepEqual(fold(messages), {
    hidden: ['w1', 'a1', 'w2', 'a2', 'w3', 'a3'],
    groups: [['w1', 3]],
  })
  // Several wakes answered by one turn count each.
  assert.deepEqual(fold([wake('w1', 'quiet'), wake('w2', 'quiet'), silent(1)]).groups, [['w1', 2]])
})

test('a question from Berga is never folded', () => {
  const input = { question: 'Publish?', options: ['Yes', 'No'] }

  for (const extra of [{ input }, { input, state: 'input-available', output: undefined }])
    for (const mark of ['quiet', 'tell'] as const)
      assert.deepEqual(
        fold([wake('w', mark), reply('a', tool('request_user_decision', extra))]),
        nothing,
      )
})

test('an explicit update stays a bubble and only its wake folds', () => {
  for (const mark of ['quiet', 'tell'] as const)
    assert.deepEqual(
      fold([wake('w', mark), reply('a', tool('Read'), text('The price changed.'))]),
      {
        hidden: ['w'],
        groups: [['w', 1]],
      },
    )
})

test('approvals, failed tools, interrupted or stopped turns, files and cards stay visible', () => {
  const shown: Part[] = [
    tool('Bash', { state: 'approval-requested' }),
    tool('Bash', { approval: { id: '1', approved: true } }),
    tool('Bash', { authorization: { decision: 'require_auth', layer: 'rule' } }),
    tool('Bash', {
      authorization: { decision: 'require_auth', layer: 'rule', resolved: 'denied' },
    }),
    tool('Bash', { state: 'output-error', errorText: 'boom' }),
    tool('Bash', { output: { exitCode: 1 } }),
    tool('render_artifact'),
    tool('send_message_to_thread', { input: { threadId: '3f1c2a9e-5b7d-4c1a-9e2f-1a2b3c4d5e6f' } }),
    tool('mcp__nuphos__channel_post'),
    { type: 'local-file', path: 'report.pdf' },
    { type: 'data-personal-memory-recall', data: { reason: 'unavailable' } },
  ]

  for (const part of shown)
    assert.deepEqual(fold([wake('w', 'quiet'), reply('a', part)]), nothing, JSON.stringify(part))
  const interrupted: Part = {
    type: 'turn-interrupted',
    id: 'i',
    reason: 'error',
    message: 'x',
    createdAt: '',
  }

  assert.deepEqual(fold([wake('w', 'tell'), reply('a', text('Partial'), interrupted)]), nothing)
  assert.deepEqual(
    fold([wake('w', 'tell'), { ...reply('a', text('Partial')), stoppedByUser: true }]),
    nothing,
  )
  assert.deepEqual(
    fold([
      wake('w', 'quiet'),
      reply('a', text('File'), { type: 'local-file', path: 'report.pdf' }),
    ]),
    nothing,
  )
  assert.deepEqual(fold([wake('w', 'quiet'), silent(1)], { protected: ['a1'] }), nothing)
})

test('a result with no answer, an unmarked wait and a turn still running are not folded', () => {
  assert.deepEqual(fold([wake('w', 'tell'), silent(1)]), nothing)
  assert.deepEqual(fold([wake('w'), silent(1)]), nothing)
  assert.deepEqual(fold([wake('w'), reply('a', text('A step is waiting.'))]), nothing)
  assert.deepEqual(fold([wake('w', 'quiet')]), nothing)
  assert.deepEqual(fold([wake('w', 'quiet'), silent(1)], { running: true }), nothing)
})

test("a person's message in the same batch keeps the whole turn visible", () => {
  assert.deepEqual(fold([wake('w', 'quiet'), person, silent(1)]), nothing)
})

test('a timeline event or a visible bubble starts a new line', () => {
  const two = [wake('w1', 'quiet'), silent(1), wake('w2', 'quiet'), silent(2)]

  assert.deepEqual(fold(two, { boundary: ['w2'] }).groups, [
    ['w1', 1],
    ['w2', 1],
  ])
  // An event in the middle of a turn keeps that turn open.
  assert.deepEqual(fold(two, { boundary: ['a2'] }).groups, [['w1', 1]])
  const messages = [
    wake('w1', 'quiet'),
    silent(1),
    wake('w2', 'tell'),
    reply('a2', text('Done.')),
    wake('w3', 'quiet'),
    silent(3),
  ]

  assert.deepEqual(fold(messages), {
    hidden: ['w1', 'a1', 'w2', 'w3', 'a3'],
    groups: [
      ['w1', 2],
      ['w3', 1],
    ],
  })
})

const quietTurn = (...parts: Part[]) => fold([wake('w', 'quiet'), reply('a', ...parts)])

test('a contact waiting for Save stays visible', () => {
  const contact = tool('mcp__nuphos__personal_person_create', {
    output: { proposed: { id: 'p1', name: 'Ana', area: 'people' } },
  })

  assert.deepEqual(quietTurn(contact), nothing)
})

test('a read that carries a hidden order warning stays visible', () => {
  assert.deepEqual(quietTurn(tool('Read', { outsideSignals: ['override'] })), nothing)
})

test('a question written as commentary, with no final answer, stays visible', () => {
  assert.deepEqual(quietTurn(text('Should I tell the guests?', 'commentary')), nothing)
  assert.deepEqual(
    quietTurn(tool('Read'), text('Should I tell the guests?', 'commentary'), turnKey),
    nothing,
  )
})

test('an unknown part or tool stays visible', () => {
  assert.deepEqual(quietTurn({ type: 'data-something-new', data: {} } as unknown as Part), nothing)
  assert.deepEqual(quietTurn(tool('mcp__other__Read')), nothing)
  assert.deepEqual(quietTurn(tool('brand_new_tool')), nothing)
})

test('only finished reads, thinking, the round mark and silence fold', () => {
  const calm: Part[] = [
    { type: 'step-start' },
    { type: 'reasoning', text: 'Nothing new.' },
    tool('Read'),
    tool('Grep'),
    tool('mcp__nuphos__berga_overview'),
    text('(no response)'),
    turnKey,
  ]

  assert.deepEqual(fold([wake('w', 'quiet'), reply('a', ...calm)]).hidden, ['w', 'a'])
  assert.deepEqual(
    quietTurn(tool('Read', { state: 'input-available', output: undefined })),
    nothing,
  )
  assert.deepEqual(quietTurn(tool('Read', { needsFullAccess: true })), nothing)
})

const recalled: Part = {
  type: 'memory-provenance',
  id: 'm',
  sessionId: 's',
  personalIds: ['one'],
  teamIds: [],
  fetchedIds: [],
  fetchedCount: 0,
  createdAt: '2027-01-02T12:00:00.000Z',
}

test('a note of recalled memories folds with its silent turn', () => {
  assert.deepEqual(quietTurn(recalled, text('(no response)')).hidden, ['w', 'a'])
})

test('a memory being proposed, saved or changed stays visible', () => {
  const saved: Part = {
    type: 'memory-ingest',
    id: 'i',
    sessionId: 's',
    kind: 'ok',
    text: 'Saved 1 memory',
    createdAt: '2027-01-02T12:00:00.000Z',
  }

  assert.deepEqual(quietTurn(recalled, saved), nothing)
  for (const name of ['memory_propose', 'memory_save', 'memory_update', 'memory_delete'])
    assert.deepEqual(quietTurn(recalled, tool(`mcp__nuphos__${name}`)), nothing, name)
  assert.deepEqual(
    quietTurn(tool('mcp__nuphos__memory_save', { state: 'approval-requested' })),
    nothing,
  )
})

const receipt = (done = 0, failed = 0): Part => ({
  type: 'data-mexerica-proof',
  data: {
    read: { files: 1, pages: 0, searches: 0 },
    done: { files: done, messages: 0, commands: 0, other: 0 },
    asked: 0,
    failed,
    unconfirmed: 0,
    refused: 0,
    items: [],
  },
})

test('a receipt folds when what it shows is only reading', () => {
  const folds = (part: Part, zen: boolean) =>
    quietWakes([wake('w', 'quiet'), reply('a', tool('Read'), part)], {
      running: false,
      protectedIds: new Set(),
      boundaryIds: new Set(),
      zen,
    }).hidden.size > 0

  assert.ok(folds(receipt(), false) && folds(receipt(), true))
  assert.ok(!folds(receipt(1), false))
  assert.ok(!folds(receipt(0, 1), false) && !folds(receipt(0, 1), true))
  // Zen mode does not draw what was saved, so there it does not count.
  assert.ok(folds(receipt(1), true))
})
