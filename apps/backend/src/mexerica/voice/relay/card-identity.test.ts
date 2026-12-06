import { describe, expect, test } from 'bun:test'

import { permissionCard, rememberPermissionCard } from './card-identity'
import { REDACTED_MAX } from './redact'

describe('the memory of card identities', () => {
  test('a title voice could not read whole, or a huge input, is not kept: the app answers', () => {
    rememberPermissionCard('long-title', { title: 'r'.repeat(REDACTED_MAX.card + 1), rawInput: {} })
    rememberPermissionCard('huge-input', {
      title: 'Write a.ts',
      rawInput: { c: 'x'.repeat(20_000) },
    })
    rememberPermissionCard('fits', { title: 'r'.repeat(REDACTED_MAX.card), rawInput: { a: 1 } })

    expect(permissionCard('long-title')).toBeUndefined()
    expect(permissionCard('huge-input')).toBeUndefined()
    expect(permissionCard('fits')).toEqual({
      title: 'r'.repeat(REDACTED_MAX.card),
      input: { a: 1 },
    })
  })

  test('a card registered again that no longer fits forgets the old one', () => {
    rememberPermissionCard('again', { title: 'Read a.ts', rawInput: { file_path: 'a.ts' } })
    rememberPermissionCard('again', { title: 'Read a.ts', rawInput: { c: 'x'.repeat(20_000) } })

    expect(permissionCard('again')).toBeUndefined()
  })

  test('past the most cards the oldest goes first', () => {
    for (let i = 0; i <= 1_000; i++)
      rememberPermissionCard(`many-${String(i)}`, {
        title: `Read ${String(i)}.ts`,
        rawInput: { i },
      })

    expect(permissionCard('many-0')).toBeUndefined()
    expect(permissionCard('many-1')).toEqual({ title: 'Read 1.ts', input: { i: 1 } })
    expect(permissionCard('many-1000')).toEqual({ title: 'Read 1000.ts', input: { i: 1_000 } })
  })

  test('a card past the longest wait is forgotten when read, not only at the next one', () => {
    const at = Date.now() + 3_600_000

    rememberPermissionCard('old', { title: 'Read old.ts', rawInput: {} }, at)
    expect(permissionCard('old', at + 10 * 60_000)).toEqual({ title: 'Read old.ts', input: {} })
    expect(permissionCard('old', at + 10 * 60_000 + 1)).toBeUndefined()
  })
})
