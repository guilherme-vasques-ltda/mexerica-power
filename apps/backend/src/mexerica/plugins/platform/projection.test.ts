import { describe, expect, test } from 'bun:test'

import { MAIL_ID } from '../../mail/manifest'

import { projectPlugins } from './projection'
import { GMAIL_ID, officialRegistry, WHATSAPP_ID } from './registry'

import type { Sources } from './projection'

const scope = { teamId: 'team-1', userId: 'user-1' }
const sources = (over: Partial<Sources> = {}): Sources => ({
  delegations: () => ['capy', 'devin'],
  whatsapp: () => ({ version: 1 }),
  gmail: async () => true,
  mail: async () => true,
  ...over,
})
const stateOf = (list: Awaited<ReturnType<typeof projectPlugins>>, id: string) =>
  list.find((item) => item.id === id)?.state

describe('projectPlugins', () => {
  test('reflects existing state without duplicates', async () => {
    const list = await projectPlugins(officialRegistry(), scope, sources())

    expect(list).toHaveLength(9)
    expect(new Set(list.map((i) => i.id)).size).toBe(9)
    expect(stateOf(list, 'mexerica.capy')).toBe('available')
    expect(stateOf(list, 'mexerica.cursor')).toBe('unavailable')
    expect(stateOf(list, WHATSAPP_ID)).toBe('available')
    expect(stateOf(list, GMAIL_ID)).toBe('available')
  })

  test('off sources project as unavailable', async () => {
    const list = await projectPlugins(
      officialRegistry(),
      scope,
      sources({ whatsapp: () => false, gmail: async () => false }),
    )

    expect(stateOf(list, WHATSAPP_ID)).toBe('unavailable')
    expect(stateOf(list, GMAIL_ID)).toBe('unavailable')
  })

  test('E-mail follows whether the person turned it on, and leaves a server without it', async () => {
    const list = (mail: Sources['mail']) =>
      projectPlugins(officialRegistry(), scope, sources({ mail }))
    const on = await list(async () => true)

    expect(on.find((item) => item.id === MAIL_ID)).toMatchObject({
      name: 'E-mail',
      description: '',
      state: 'available',
    })
    expect(stateOf(await list(async () => false), MAIL_ID)).toBe('unavailable')
    expect(
      stateOf(
        await list(async () => {
          throw new Error('boom')
        }),
        MAIL_ID,
      ),
    ).toBe('error')
    expect((await list(async () => null)).map((item) => item.id)).not.toContain(MAIL_ID)
  })

  test('a source that throws marks only its own items', async () => {
    const list = await projectPlugins(
      officialRegistry(),
      scope,
      sources({
        gmail: async () => {
          throw new Error('boom')
        },
      }),
    )

    expect(list).toHaveLength(9)
    expect(stateOf(list, GMAIL_ID)).toBe('error')
    expect(stateOf(list, WHATSAPP_ID)).toBe('available')
    expect(JSON.stringify(list)).not.toContain('boom')
  })

  test('is read only: the registry and the scope are untouched and sources are called with the scope', async () => {
    const registry = officialRegistry()
    const before = JSON.stringify(registry)
    const seen: unknown[] = []
    const delegations: Sources['delegations'] = (s) => {
      seen.push(s)

      return []
    }

    await projectPlugins(registry, scope, sources({ delegations }))
    expect(JSON.stringify(registry)).toBe(before)
    expect(seen.every((s) => s === scope)).toBe(true)
  })

  test('exposes no entry, secret or permission detail', async () => {
    const [item] = await projectPlugins(officialRegistry(), scope, sources())

    expect(Object.keys(item!).toSorted((a, b) => a.localeCompare(b))).toEqual([
      'description',
      'id',
      'kind',
      'name',
      'origin',
      'state',
      'version',
    ])
  })
})
