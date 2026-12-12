// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'

import { fingerprint, pack, unpack } from './cache'
import { cosine, DIMENSIONS, fuse, semanticQuery, validVector } from './rank'

test('fusion counts each independent rank once and prefers text on a tie', () => {
  expect(fuse(['a', 'a', 'both'], ['c', 'both'], 3)).toEqual(['both', 'a', 'c'])
  expect(fuse(['a', 'b'], [], 1)).toEqual(['a'])
  expect(fuse([], ['c'], 2)).toEqual(['c'])
  expect(fuse(['a'], ['b'], 0)).toEqual([])
})

test('only natural language goes to the local model', () => {
  for (const q of [
    '',
    'sim',
    'ok!',
    '/test',
    'a/b',
    'API',
    'ref_45',
    'user@example.org',
    '"pedidos"',
    'plan -except',
    'deploy\u0000',
    'x'.repeat(1001),
  ]) {
    expect(semanticQuery(q)).toBe(false)
  }
  for (const q of ['Quem aprova as compras?', 'Where are orders stored?', '注文履歴']) {
    expect(semanticQuery(q)).toBe(true)
  }
})

test('cache requires normalized finite vectors, the same model and the same content', () => {
  const hash = fingerprint('a')
  const vector = Array<number>(DIMENSIONS).fill(1 / Math.sqrt(DIMENSIONS))
  const cached = pack(hash, vector)
  const restored = unpack(hash, cached)

  expect(cosine(restored!, vector)).toBeCloseTo(1, 6)
  expect(cosine([], [])).toBe(0)
  expect(cosine([1], [])).toBe(0)
  expect(unpack(hash, { ...cached, model: 'other' })).toBeUndefined()
  expect(unpack(fingerprint('b'), cached)).toBeUndefined()
  expect(unpack(hash, { ...cached, data: 'a'.repeat(2048) })).toBeUndefined()
  expect(unpack(hash, { ...cached, data: 'bad' })).toBeUndefined()
  vector[0] = NaN
  expect(validVector(vector)).toBe(false)
  expect(unpack(hash, pack(hash, vector))).toBeUndefined()
})
