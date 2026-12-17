import { expect, test } from 'bun:test'

import { personalMemoryOnly, personalMemoryTools } from './memory'

type Tool = { description: string; execute: (input: unknown, options: unknown) => Promise<unknown> }

const calls: unknown[] = []
let found: unknown = { ok: true, kind: 'search', results: [] }
const native = {
  save_memory: {
    description: 'save',
    execute: (input: unknown) => {
      calls.push(['save', input])

      return Promise.resolve({ ok: true, scope: 'personal' })
    },
  },
  memory_get: {
    description: 'get',
    execute: (input: unknown) => {
      calls.push(['get', input])

      return Promise.resolve(found)
    },
  },
  memory_delete: { description: 'delete', execute: () => Promise.resolve({ ok: true }) },
  team_playbook: { description: 'playbook' },
}
const tools = personalMemoryTools(native) as Record<string, Tool>
const run = (name: string, input: unknown) => tools[name]!.execute(input, {})
const refusedResult = expect.objectContaining({ ok: false })

test('Berga gets only searching and saving its person’s own memories', async () => {
  expect(Object.keys(tools)).toEqual(['save_memory', 'memory_get'])
  expect(tools.save_memory!.description).toContain('"personal"')
  expect(tools.memory_get!.description).toContain('no memoryId')
  expect(personalMemoryOnly(native).definitions.map((d) => (d as { name: string }).name)).toEqual([
    'save_memory',
    'memory_get',
  ])

  calls.length = 0
  expect(await run('save_memory', { scope: 'personal', text: 'Gosta de café' })).toEqual({
    ok: true,
    scope: 'personal',
  })
  expect(await run('save_memory', { scope: 'team', text: 'x' })).toEqual(refusedResult)
  expect(await run('save_memory', { text: 'x' })).toEqual(refusedResult)
  expect(calls).toEqual([['save', { scope: 'personal', text: 'Gosta de café' }]])
})

test('a memory read is a personal search; an id, tags, a team scope or no query never runs', async () => {
  calls.length = 0
  for (const input of [
    {},
    { query: 'café' },
    { scope: 'team', query: 'café' },
    { scope: 'personal', memoryId: 'm1' },
    { scope: 'personal', query: 'café', memoryId: 'm1' },
    { scope: 'personal', query: 'café', tags: ['x'] },
    { scope: 'personal', query: '  ' },
  ])
    expect(await run('memory_get', input)).toEqual(refusedResult)
  expect(calls).toEqual([])

  found = { ok: true, kind: 'search', results: [{ scope: 'personal', text: 'café' }] }
  expect(await run('memory_get', { scope: 'personal', query: 'café' })).toEqual(found)
})

test('a result that is not only the person’s own memories never reaches the model', async () => {
  for (const output of [
    { ok: true, kind: 'search', results: [{ scope: 'personal' }, { scope: 'team' }] },
    { ok: true, kind: 'record', scope: 'team' },
    { ok: true, kind: 'gene' },
    { kind: 'search', results: [] },
  ]) {
    found = output
    expect(await run('memory_get', { scope: 'personal', query: 'café' })).toEqual(refusedResult)
  }
})

test('no memory provider, no memory tools', () => {
  expect(personalMemoryTools({})).toEqual({})
  expect(personalMemoryOnly({}).definitions).toEqual([])
})
