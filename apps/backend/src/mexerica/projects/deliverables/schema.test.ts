import { describe, expect, test } from 'bun:test'

import {
  DELIVERABLE_LIMITS,
  createDeliverableSchema,
  listDeliverablesSchema,
  updateDeliverableSchema,
} from './schema'

const base = { kind: 'spec', title: 'Plano da loja' } as const
const ok = (folder: string) => createDeliverableSchema.safeParse({ ...base, folder }).success

describe('deliverable schema', () => {
  test('a new deliverable starts as a to-do at the project root with empty text', () => {
    expect(createDeliverableSchema.parse(base)).toEqual({
      kind: 'spec',
      title: 'Plano da loja',
      folder: '',
      status: 'todo',
      content: '',
    })
  })

  test('the text fits 200 KB in UTF-8 bytes, not characters', () => {
    const max = DELIVERABLE_LIMITS.contentBytes

    expect(max).toBe(200 * 1024)
    expect(createDeliverableSchema.safeParse({ ...base, content: 'a'.repeat(max) }).success).toBe(
      true,
    )
    expect(
      createDeliverableSchema.safeParse({ ...base, content: 'a'.repeat(max + 1) }).success,
    ).toBe(false)
    expect(
      createDeliverableSchema.safeParse({ ...base, content: 'é'.repeat(max / 2 + 1) }).success,
    ).toBe(false)
  })

  test('a title has 1 to 120 characters', () => {
    expect(createDeliverableSchema.safeParse({ ...base, title: 'x'.repeat(120) }).success).toBe(
      true,
    )
    expect(createDeliverableSchema.safeParse({ ...base, title: 'x'.repeat(121) }).success).toBe(
      false,
    )
    expect(createDeliverableSchema.safeParse({ ...base, title: '   ' }).success).toBe(false)
  })

  test('a folder goes at most 3 levels deep and never climbs out', () => {
    expect(ok('docs')).toBe(true)
    expect(ok('docs/loja/v1')).toBe(true)
    expect(ok('docs/loja/v1/extra')).toBe(false)
    expect(ok('../fora')).toBe(false)
    expect(ok('docs//loja')).toBe(false)
    expect(ok('/docs')).toBe(false)
    expect(ok('docs/')).toBe(false)
    expect(ok('do\u0000cs')).toBe(false)
  })

  test('only kinds and states the apps know are accepted', () => {
    expect(createDeliverableSchema.safeParse({ ...base, kind: 'note' }).success).toBe(false)
    expect(createDeliverableSchema.safeParse({ ...base, status: 'blocked' }).success).toBe(false)
    expect(createDeliverableSchema.safeParse({ ...base, extra: 1 }).success).toBe(false)
  })

  test('a link is a web address and only a file carries one', () => {
    const file = { ...base, kind: 'file' }

    expect(
      createDeliverableSchema.safeParse({ ...file, link: 'https://example.com/a.pdf' }).success,
    ).toBe(true)
    expect(
      createDeliverableSchema.safeParse({ ...file, link: 'ftp://example.com/a.pdf' }).success,
    ).toBe(false)
    expect(
      createDeliverableSchema.safeParse({ ...base, link: 'https://example.com/a.pdf' }).success,
    ).toBe(false)
  })

  test('a change names the revision it was made on', () => {
    expect(updateDeliverableSchema.safeParse({ status: 'done' }).success).toBe(false)
    expect(updateDeliverableSchema.parse({ expectedRevision: 2, status: 'done' })).toEqual({
      expectedRevision: 2,
      status: 'done',
    })
    expect(updateDeliverableSchema.safeParse({ expectedRevision: 2, link: null }).success).toBe(
      true,
    )
  })

  test('the list filters by kind, state and folder', () => {
    expect(listDeliverablesSchema.parse({ kind: 'plan', status: 'done', folder: 'a/b' })).toEqual({
      kind: 'plan',
      status: 'done',
      folder: 'a/b',
    })
    expect(listDeliverablesSchema.safeParse({ kind: 'nope' }).success).toBe(false)
  })
})
