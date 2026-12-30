import { expect, test } from 'bun:test'

import { hasTokenShape, textPieces } from './long-text'

const token = `ghp_${'x9Y8'.repeat(9)}`

test('a piece never cuts a token, and repeats what came just before the cut', () => {
  const words = [...Array<string>(6).fill('word'), 'one_long-token.of-the-text', 'word', 'word']
  const pieces = [...textPieces(words.join(' '), 32, 10)]

  expect(pieces.length).toBeGreaterThan(1)
  expect(words).toEqual(expect.arrayContaining(pieces.flatMap((piece) => piece.trim().split(' '))))
  expect(pieces.some((piece) => piece.includes('one_long-token.of-the-text'))).toBe(true)
  expect([...textPieces('short')]).toEqual(['short'])
})

test('a key is found wherever the cut falls', async () => {
  const size = 512 * 1024

  for (const before of [size - 60, size - 20, size, size + 5]) {
    const text = `${'a '.repeat(before / 2)}${token}${' a'.repeat(100)}`

    expect(await hasTokenShape(text)).toBe(true)
  }
  expect(await hasTokenShape('a '.repeat(size))).toBe(false)
})

test('one very long word is still read in pieces, with a key block inside it whole', async () => {
  const size = 512 * 1024
  const line = (edge: string) => `-----${edge} PRIVATE KEY-----`
  const block = `${line('BEGIN')}${'x9Y8'.repeat(400)}${line('END')}`
  const longest = Math.max(...[...textPieces('a'.repeat(size * 3))].map(({ length }) => length))

  expect(longest).toBeLessThan(size * 1.5)
  for (const before of [size - 5000, size - 800, size + 3000]) {
    const text = `${'a'.repeat(before)}${block}${'a'.repeat(size)}`

    expect(await hasTokenShape(text)).toBe(true)
  }
  expect(await hasTokenShape('a'.repeat(size * 3))).toBe(false)
})
