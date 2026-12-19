import { describe, expect, test } from 'bun:test'

import { fields, literalPattern, MAX_BODY, operation, search } from './model'

const op = () => `${String(Date.now())}-${crypto.randomUUID()}`

describe('personal notes model', () => {
  test('treats every search character literally', () => {
    expect(literalPattern('a.b').test('axb')).toBe(false)
    expect(literalPattern('a.b').test('nota A.B')).toBe(true)
    expect(literalPattern('(x|y)*').test('(x|y)*')).toBe(true)
    expect(literalPattern('(x|y)*').test('x')).toBe(false)
    expect(literalPattern('[a]\\').test('[A]\\')).toBe(true)
    expect(literalPattern('ÇÃO').test('ação')).toBe(true)
  })

  test('accepts long text and markup as plain text, refuses empty or oversized notes', () => {
    const markup = '<img src=x onerror="alert(1)"><script>alert(2)</script>'

    expect(fields.parse({ title: '', body: markup, category: '' }).body).toBe(markup)
    expect(fields.safeParse({ title: '', body: 'x'.repeat(MAX_BODY), category: '' }).success).toBe(
      true,
    )
    expect(
      fields.safeParse({ title: '', body: 'x'.repeat(MAX_BODY + 1), category: '' }).success,
    ).toBe(false)
    expect(fields.safeParse({ title: ' ', body: '  ', category: 'Casa' }).success).toBe(false)
    expect(search.safeParse({ query: '  ' }).success).toBe(false)
    expect(
      operation.safeParse({
        kind: 'note.edit',
        id: crypto.randomUUID(),
        opId: op(),
        baseRev: 0,
        fields: { title: 'A', body: '', category: '' },
      }).success,
    ).toBe(false)
  })

  test('color, pin and archive are optional, so a note from an older app still validates', () => {
    expect(fields.safeParse({ title: 'A', body: '', category: '' }).success).toBe(true)
    expect(
      fields.parse({
        title: 'A',
        body: '',
        category: '',
        color: 'yellow',
        pinned: true,
        archived: false,
      }),
    ).toMatchObject({ color: 'yellow', pinned: true, archived: false })
    expect(fields.safeParse({ title: 'A', body: '', category: '', color: '' }).success).toBe(true)
    expect(fields.safeParse({ title: 'A', body: '', category: '', color: '#ff0000' }).success).toBe(
      false,
    )
    expect(fields.safeParse({ title: 'A', body: '', category: '', pinned: 'yes' }).success).toBe(
      false,
    )
    expect(fields.safeParse({ title: 'A', body: '', category: '', shared: true }).success).toBe(
      false,
    )
  })
})
