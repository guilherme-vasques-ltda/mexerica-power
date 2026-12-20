import { describe, expect, test } from 'bun:test'

import { assertMayChangeAudience, mayStartBot } from './audience-guard'

describe('only Bot work starts Bots on its own (MEP-714)', () => {
  test('an agent task may be picked up by a schedule, an automation or the Berga', () => {
    for (const by of ['schedule', 'automation', 'berga', 'bot', 'owner'] as const)
      expect(mayStartBot({ audience: 'agent', kind: 'task' }, by)).toEqual({ allow: true })
  })

  test('a person task never starts a Bot without the owner', () => {
    for (const by of ['schedule', 'automation', 'berga', 'bot'] as const)
      expect(mayStartBot({ audience: 'person', kind: 'task' }, by).allow).toBe(false)
    expect(mayStartBot({ audience: 'person', kind: 'task' }, 'owner')).toEqual({ allow: true })
  })

  test('a routine never starts a Bot without the owner, whoever it is for', () => {
    for (const audience of ['person', 'agent'] as const) {
      for (const by of ['schedule', 'automation', 'berga', 'bot'] as const)
        expect(mayStartBot({ audience, kind: 'routine' }, by).allow).toBe(false)
      expect(mayStartBot({ audience, kind: 'routine' }, 'owner')).toEqual({ allow: true })
    }
  })

  test('an item that does not say whom it is for counts as a person’s', () => {
    expect(mayStartBot({ kind: 'task' }, 'automation').allow).toBe(false)
    expect(mayStartBot({ audience: 'robot' as never, kind: 'task' }, 'berga').allow).toBe(false)
    expect(mayStartBot({ audience: 'agent' }, 'berga').allow).toBe(false)
  })

  test('a refusal says why', () => {
    const verdict = mayStartBot({ audience: 'person', kind: 'task' }, 'berga')

    expect(verdict.allow).toBe(false)
    if (!verdict.allow) expect(verdict.reason).toMatch(/owner/i)
  })
})

describe('handing a person’s task to a Bot is the owner’s call', () => {
  test('only the owner may turn a person task or a routine into Bot work', () => {
    expect(() =>
      assertMayChangeAudience({ audience: 'person', kind: 'task' }, 'agent', 'owner'),
    ).not.toThrow()
    for (const by of ['schedule', 'automation', 'berga', 'bot'] as const)
      expect(() =>
        assertMayChangeAudience({ audience: 'person', kind: 'task' }, 'agent', by),
      ).toThrow(/owner/i)
  })

  test('anyone may hand Bot work back to the person', () => {
    expect(() =>
      assertMayChangeAudience({ audience: 'agent', kind: 'task' }, 'person', 'bot'),
    ).not.toThrow()
  })
})
