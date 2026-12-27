import assert from 'node:assert/strict'
import { test } from 'node:test'

import { games } from './examples.ts'
import { gameBlock, gameOffer, isGame, parseProposal, revise } from './project.ts'

import type { AgentPersistedMessage } from '../../api/agent-types'
import type { Level } from './project.ts'

const base = games[0]
const level = base.levels[0]
const fence = (value: unknown) => ['```json', JSON.stringify(value), '```'].join('\r\n')
const message = { metadata: { sender: { id: 'game', type: 'agent' } } } as AgentPersistedMessage

test('Only accept complete, bounded projects or exact changes', () => {
  for (const game of games) assert.ok(isGame(game))
  for (const value of [
    null,
    {},
    [],
    { speed: 1.2 },
    { speed: 0 },
    { level: 1, changes: {} },
    { level: 1, changes: { seconds: '30' } },
    { ...base, code: 'unexpected' },
    { ...base, version: 2 },
    { ...base, levels: Array(9).fill(level) },
    { ...base, levels: [{ ...level, ai: 'unknown' }] },
    { ...base, levels: [{ ...level, wrap: 0 }] },
    { ...base, title: 'a'.repeat(61) },
  ])
    assert.equal(parseProposal(JSON.stringify(value)), null)
  assert.equal(parseProposal('{"__proto__":{}}'), null)
  assert.equal(parseProposal(`${' '.repeat(8193)}{"speed":1}`), null)
})
test('Stage changes preserve unrelated fields and cannot add missing stages', () => {
  const patch = { level: 1, changes: { seconds: 55 } }

  assert.deepEqual(revise(base, patch), {
    ...base,
    levels: [{ ...level, seconds: 55 }, base.levels[1]],
  })
  assert.equal(level.seconds, 40)
  assert.equal(revise(undefined, patch), null)
  assert.equal(revise(base, { ...patch, level: 3 }), null)
  assert.equal(revise(base, { level: 1, changes: { goal: 'survive', power: 'magnet' } }), null)
  assert.equal(revise(base, { level: 1, changes: { enemies: 0, power: 'freeze' } }), null)
  assert.equal(
    revise(base, { level: 1, changes: { goal: 'survive', power: 'shield' } })?.levels[0].goal,
    'survive',
  )
})
test('Only finished proposals from the installed Bot are actionable', () => {
  const text = ['Example', '```mexerica-games', '{"speed":3}', '```'].join('\n')

  assert.deepEqual(gameOffer(message, 'game', text)?.proposal, { speed: 3 })
  assert.equal(gameOffer(message, 'other', text), null)
  assert.equal(gameOffer({ ...message, stoppedByUser: true }, 'game', text), null)
  assert.equal(gameOffer(message, 'game', text.slice(0, -1)), null)
})

test('Story and controls can change without replacing the level design', () => {
  const story = { hero: 'Sol', opening: 'A lamp went out.', ending: 'The harbor shines.' }
  const patch = { story, controls: 'drag' } as const
  const chapter = { level: 2, changes: { beat: 'Bring the spark home.' } }

  assert.deepEqual(parseProposal(JSON.stringify(patch)), patch)
  assert.deepEqual(parseProposal(JSON.stringify(chapter)), chapter)
  const next = revise(revise(base, patch) ?? undefined, chapter)

  assert.deepEqual(next, {
    ...base,
    ...patch,
    levels: [level, { ...base.levels[1], ...chapter.changes }],
  })
  for (const value of [
    { ...story, hero: 'a'.repeat(49) },
    { ...story, opening: 'a'.repeat(181) },
    { ...story, ending: 'a'.repeat(181) },
    { ...story, hero: '  ' },
    { ...story, opening: 'abc\ndef' },
    { ...story, ending: ' trailing' },
    { ...story, extra: true },
    { hero: 'Sol' },
    null,
  ]) {
    assert.equal(parseProposal(JSON.stringify({ story: value })), null)
    assert.equal(isGame({ ...base, story: value }), false)
  }
  for (const invalid of [
    { controls: 'mouse' },
    { layout: 'unknown' },
    { level: 1, changes: { beat: 'a'.repeat(141) } },
    { level: 1, changes: { beat: '' } },
  ])
    assert.equal(parseProposal(JSON.stringify(invalid)), null)
})

test('Custom maps enforce bounds, spacing and target count on complete games and revisions', () => {
  const first: [number, number] = [116, 100]
  const stage: Level = {
    ...level,
    target: 2,
    home: [46, 100],
    points: [first, [176, 100]],
  }
  const custom = { ...base, levels: [stage] }

  assert.deepEqual(parseProposal(JSON.stringify(custom)), custom)
  for (const changes of [
    { home: [45, 100] },
    { home: [46, 99] },
    { home: [46.5, 100] },
    { home: [47, 100] },
    {
      points: [first, [175, 100]],
    },
    {
      points: [first, [675, 490]],
    },
    {
      points: [first, [674, 491]],
    },
    {
      points: [first, [674, 490, 1]],
    },
    { points: [first] },
    { points: [] },
    { target: 1 },
    { goal: 'survive' },
  ])
    assert.equal(isGame({ ...custom, levels: [{ ...stage, ...changes }] }), false)
  assert.equal(isGame({ ...base, levels: [{ ...level, home: [46, 100] }] }), false)
  assert.equal(isGame({ ...base, levels: [{ ...level, target: 1, points: [[360, 296]] }] }), false)

  assert.ok(isGame(custom))
  assert.equal(revise(custom, { level: 1, changes: { target: 3 } }), null)
  assert.equal(revise(custom, { level: 1, changes: { home: [47, 100] } }), null)
  assert.deepEqual(revise(custom, { level: 1, changes: { seconds: 60 } })?.levels[0], {
    ...stage,
    seconds: 60,
  })
})

test('A single JSON fence is a fallback only for a complete game or a level revision', () => {
  const patch = { level: 1, changes: { seconds: 60 } }

  for (const proposal of [base, patch]) {
    assert.deepEqual(gameOffer(message, 'game', fence(proposal))?.proposal, proposal)
  }
  for (const text of [
    fence({ speed: 3 }),
    fence({ title: 'Invoice' }),
    fence({ levels: [] }),
    fence({ level: 1, changes: { unknown: true } }),
    [fence(base), fence(patch)].join('\n'),
    [fence(base), fence(patch).replace('json', 'mexerica-games')].join('\n'),
    `${'x'.repeat(40000)}\n${fence(base)}`,
  ])
    assert.equal(gameOffer(message, 'game', text), null)
})

test('a visible correction path for malformed game replies, including the twelve reviewed deviations', () => {
  const survival = { ...level, goal: 'survive', target: 1, power: 'shield' }
  const sample = { ...base, levels: [survival] }
  const marked = (v: unknown) => fence(v).replace('json', 'mexerica-games')

  for (const source of [fence(sample), marked(sample).replace('mexerica-games', 'Mexerica-Games')])
    assert.deepEqual(gameOffer(message, 'game', source)?.proposal, sample)
  for (const source of [
    ...[
      { power: 'magnet' },
      { power: null },
      { power: 'none' },
      { target: 0 },
      { target: undefined },
      { seconds: 8 },
      { item: 'battery' },
    ].map((changes) => marked({ ...base, levels: [{ ...survival, ...changes }] })),
    marked({ ...base, story: 'incomplete' }),
    marked(sample).replace('}\r', ',}\r'),
    marked([
      { level: 1, changes: { seconds: 30 } },
      { level: 2, changes: { seconds: 40 } },
    ]),
    marked({ speed: 3, level: 1, changes: { seconds: 30 } }),
  ]) {
    assert.equal(gameOffer(message, 'game', source), null)
    assert.ok(gameBlock(message, 'game', source))
    assert.equal(gameBlock(message, 'another bot', source), null)
  }
})
