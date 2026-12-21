import { describe, expect, test } from 'bun:test'

import {
  CATALOG_MAX_BYTES,
  CATALOG_MAX_ITEMS,
  matchPack,
  parsePackStates,
  renderCatalog,
  resolvePacks,
} from './model'

import type { PackItem } from './model'

const item = (kind: 'mcp' | 'skill', name: string, description = 'does things'): PackItem => ({
  id: kind === 'mcp' ? `mcp:${name.padEnd(24, '0')}` : `skill:${name}`,
  kind,
  name,
  description,
})
const a = item('skill', 'alpha')
const b = item('skill', 'beta')
const c = item('mcp', 'abcdef')
const items = [a, b, c]

describe('resolvePacks matrix', () => {
  test('no states: everything is visible, nothing listed (default keeps today)', () => {
    const r = resolvePacks({ items, states: {}, loaded: [], turn: 't1' })

    expect(r.visible).toEqual(items)
    expect(r.hidden).toEqual([])
    expect(r.catalog).toEqual([])
  })

  test('always / catalog / off', () => {
    const r = resolvePacks({
      items,
      states: { [b.id]: 'catalog', [c.id]: 'off' },
      loaded: [],
      turn: 't1',
    })

    expect(r.visible.map((i) => i.name)).toEqual(['alpha'])
    expect(r.hidden.map((i) => i.name)).toEqual(['beta', 'abcdef'])
    expect(r.catalog.map((i) => i.name)).toEqual(['beta'])
  })

  test('a loaded catalog pack shows from the next turn, not the one that loaded it', () => {
    const states = { [b.id]: 'catalog' as const }
    const loaded = [{ id: b.id, since: 't1' }]

    expect(resolvePacks({ items, states, loaded, turn: 't1' }).visible).not.toContain(b)
    expect(resolvePacks({ items, states, loaded, turn: 't2' }).visible).toContain(b)
    expect(resolvePacks({ items, states, loaded, turn: 't2' }).catalog).toEqual([])
  })

  test('a drop takes effect only after the turn that asked', () => {
    const states = { [b.id]: 'catalog' as const }
    const loaded = [{ id: b.id, since: 't1', dropTurn: 't2' }]

    expect(resolvePacks({ items, states, loaded, turn: 't2' }).visible).toContain(b)
    const next = resolvePacks({ items, states, loaded, turn: 't3' })

    expect(next.visible).not.toContain(b)
    expect(next.keep).toEqual([])
    expect(next.changed).toBe(true)
  })

  test('off wins over a loaded entry', () => {
    const r = resolvePacks({
      items,
      states: { [b.id]: 'off' },
      loaded: [{ id: b.id, since: 't1' }],
      turn: 't2',
    })

    expect(r.visible).not.toContain(b)
    expect(r.catalog).not.toContain(b)
    expect(r.keep).toEqual([])
  })

  test('a revoked pack (no longer an item) is pruned from the loaded set', () => {
    const r = resolvePacks({
      items: [a],
      states: { [b.id]: 'catalog' },
      loaded: [{ id: b.id, since: 't1' }],
      turn: 't2',
    })

    expect(r.keep).toEqual([])
    expect(r.changed).toBe(true)
  })
})

describe('catalog block', () => {
  test('empty without a catalog', () => {
    expect(renderCatalog([])).toBe('')
  })

  test('is deterministic and sorted, so the prefix is stable', () => {
    expect(renderCatalog([b, a])).toBe(renderCatalog([a, b]))
    expect(renderCatalog([b, a]).indexOf('alpha')).toBeLessThan(
      renderCatalog([b, a]).indexOf('beta'),
    )
  })

  test('stays under the item and byte limits and says how many were left out', () => {
    const many = Array.from({ length: 100 }, (_, i) =>
      item('skill', `skill-${String(i).padStart(3, '0')}`, 'x'.repeat(500)),
    )
    const block = renderCatalog(many)

    expect(Buffer.byteLength(block)).toBeLessThanOrEqual(CATALOG_MAX_BYTES + 64)
    expect(block.split('\n').filter((l) => l.startsWith('- skill:')).length).toBeLessThanOrEqual(
      CATALOG_MAX_ITEMS,
    )
    expect(block).toContain('more not listed')
  })

  test('descriptions are one clean short line', () => {
    const block = renderCatalog([item('skill', 'x', 'line\nbreak \u202e hidden')])

    expect(block.split('\n').filter((l) => l.startsWith('- skill:x'))).toHaveLength(1)
    expect(block).not.toContain('\u202e')
  })
})

describe('parsePackStates and matchPack', () => {
  test('keeps catalog and off, drops always, refuses junk', () => {
    expect(parsePackStates({ [a.id]: 'always', [b.id]: 'off' })).toEqual({ [b.id]: 'off' })
    expect(parsePackStates({ nope: 'off' })).toBeNull()
    expect(parsePackStates({ [a.id]: 'maybe' })).toBeNull()
    expect(parsePackStates([])).toBeNull()
  })

  test('matches by name or kind:name and flags ambiguity', () => {
    const twin = item('mcp', 'alpha')

    expect(matchPack([a, b], 'ALPHA').pack).toBe(a)
    expect(matchPack([a, twin], 'alpha').ambiguous).toBe(true)
    expect(matchPack([a, twin], 'mcp:alpha').pack).toBe(twin)
    expect(matchPack([a], 'zeta').pack).toBeUndefined()
  })
})
