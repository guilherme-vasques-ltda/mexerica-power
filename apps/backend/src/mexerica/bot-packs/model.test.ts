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

const item = (name: string, description = 'does things'): PackItem => ({
  id: `mcp:${Buffer.from(name).toString('hex').padEnd(24, '0').slice(0, 24)}`,
  kind: 'mcp',
  name,
  description,
})
const a = item('alpha')
const b = item('beta')
const c = item('abcdef')
const items = [a, b, c]

const offer = (input: Partial<Parameters<typeof resolvePacks>[0]>) =>
  resolvePacks({ items, states: {}, loaded: [], order: 1, at: 'offer', ...input })

describe('resolvePacks matrix', () => {
  test('no states: everything is visible, nothing listed (default keeps today)', () => {
    const r = offer({})

    expect(r.visible).toEqual(items)
    expect(r.hidden).toEqual([])
    expect(r.catalog).toEqual([])
  })

  test('always / catalog / off', () => {
    const r = offer({ states: { [b.id]: 'catalog', [c.id]: 'off' } })

    expect(r.visible.map((i) => i.name)).toEqual(['alpha'])
    expect(r.hidden.map((i) => i.name)).toEqual(['beta', 'abcdef'])
    expect(r.catalog.map((i) => i.name)).toEqual(['beta'])
  })

  test('a load counts only for a turn that began after it, never for an older one still running', () => {
    const states = { [b.id]: 'catalog' as const }
    const loaded = [{ id: b.id, rev: 1, since: 2 }]

    for (const at of ['offer', 'call'] as const) {
      expect(offer({ states, loaded, order: 0, at }).visible).not.toContain(b)
      expect(offer({ states, loaded, order: 1, at }).visible).not.toContain(b)
      expect(offer({ states, loaded, order: 2, at }).visible).not.toContain(b)
      expect(offer({ states, loaded, order: 3, at }).visible).toContain(b)
    }
    expect(offer({ states, loaded, order: 3 }).catalog).toEqual([])
  })

  test('a drop refuses calls at once and leaves the offer from the next turn', () => {
    const states = { [b.id]: 'catalog' as const }
    const loaded = [{ id: b.id, rev: 2, since: 1, dropped: 2 }]

    expect(offer({ states, loaded, order: 2 }).visible).toContain(b)
    expect(offer({ states, loaded, order: 2, at: 'call' }).visible).not.toContain(b)
    expect(offer({ states, loaded, order: 3 }).visible).not.toContain(b)
    expect(offer({ states, loaded, order: 3 }).catalog).toContain(b)
  })

  test('off wins over a loaded entry', () => {
    const r = offer({
      states: { [b.id]: 'off' },
      loaded: [{ id: b.id, rev: 1, since: 1 }],
      order: 2,
    })

    expect(r.visible).not.toContain(b)
    expect(r.catalog).not.toContain(b)
  })

  test('a loaded pack the Bot no longer has adds nothing', () => {
    const r = offer({
      items: [a],
      states: { [b.id]: 'catalog' },
      loaded: [{ id: b.id, rev: 1, since: 1 }],
      order: 2,
    })

    expect(r.visible).toEqual([a])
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
      item(`skill-${String(i).padStart(3, '0')}`, 'x'.repeat(500)),
    )
    const block = renderCatalog(many)

    expect(Buffer.byteLength(block)).toBeLessThanOrEqual(CATALOG_MAX_BYTES + 64)
    expect(block.split('\n').filter((l) => l.startsWith('- mcp:')).length).toBeLessThanOrEqual(
      CATALOG_MAX_ITEMS,
    )
    expect(block).toContain('more not listed')
  })

  test('descriptions are one clean short line', () => {
    const block = renderCatalog([item('x', 'line\nbreak \u202e hidden')])

    expect(block.split('\n').filter((l) => l.startsWith('- mcp:x'))).toHaveLength(1)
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
    const twin = item('alpha')

    expect(matchPack([a, b], 'ALPHA').pack).toBe(a)
    expect(matchPack([a, twin], 'alpha').ambiguous).toBe(true)
    expect(matchPack([a, twin], 'mcp:alpha').ambiguous).toBe(true)
    expect(matchPack([a], 'zeta').pack).toBeUndefined()
  })
})
