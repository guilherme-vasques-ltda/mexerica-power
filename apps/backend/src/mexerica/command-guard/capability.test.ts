import { beforeEach, describe, expect, test } from 'bun:test'

import { useDb } from '@/lib/test/doubles/db'
import { mexericaBotCapabilities } from '@/mexerica/default-model/apply'

import { catastropheGuardOffered } from '../../../../desktop/shared/mexerica/approval-default.ts'

import { commandGuardCapabilities } from './capability'

type Row = Record<string, unknown>
const tables = new Map<string, Row[]>()
const rows = (name: string) => tables.get(name) ?? tables.set(name, []).get(name)!
const at = (row: Row, path: string) =>
  path.split('.').reduce<unknown>((value, key) => (value as Row | undefined)?.[key], row)
const matches = (row: Row, query: Row) =>
  Object.entries(query).every(([path, want]) =>
    want && typeof want === 'object' && '$ne' in want
      ? at(row, path) !== want.$ne
      : at(row, path) === want,
  )

useDb({
  db: () => ({
    collection: (name: string) => ({
      findOne: (query: Row) =>
        Promise.resolve(rows(name).find((row) => matches(row, query)) ?? null),
      updateOne(
        query: Row,
        change: { $setOnInsert?: Row; $set?: Row },
        options?: { upsert?: boolean },
      ) {
        const found = rows(name).find((entry) => matches(entry, query))
        const row = found ?? (options?.upsert ? { ...query, ...change.$setOnInsert } : undefined)

        if (row && !found) rows(name).push(row)
        if (row) Object.assign(row, change.$set)

        return Promise.resolve()
      },
    }),
  }),
})

const { initializeSessionBypass, getSessionBypass } = await import('@/lib/agent/auto-mode/store')
const { shouldInitializePermissionMode } = await import('@/routes/agent/chat-permission-mode')

const OWNER = 'owner-1'
const first = (permissionMode?: 'auto' | 'bypass') => ({
  id: 'session',
  ...(permissionMode ? { permissionMode } : {}),
  messages: [{ id: 'm1', role: 'user' as const, parts: [{ type: 'text' as const, text: 'Oi' }] }],
})

function conversation(sessionId: string, extra: Record<string, unknown> = {}) {
  rows('agent_conversations').push({ sessionId, userId: OWNER, teamId: 'team-1', ...extra })
}

/** What a new chat does with the mode the app sends on its first turn (routes-chat-post.ts). */
async function firstTurn(sessionId: string, permissionMode?: 'auto' | 'bypass') {
  const body = first(permissionMode)

  if (shouldInitializePermissionMode(body, null))
    await initializeSessionBypass(sessionId, OWNER, body.permissionMode === 'bypass')

  return getSessionBypass(sessionId, OWNER)
}

beforeEach(() => tables.clear())

describe('catastropheGuard capability (MEP-1411)', () => {
  test('the Bots capabilities announce it, in the shape the Desktop reads', () => {
    expect(commandGuardCapabilities()).toEqual({ catastropheGuard: 1 })
    expect(mexericaBotCapabilities()).toMatchObject({ catastropheGuard: 1 })
    expect(catastropheGuardOffered(mexericaBotCapabilities())).toBe(true)
  })

  test('a new app on an older server, without the field, keeps asking first', () => {
    const { catastropheGuard: _gone, ...older } = mexericaBotCapabilities()

    expect(catastropheGuardOffered(older)).toBe(false)
    expect(catastropheGuardOffered(null)).toBe(false)
    expect(catastropheGuardOffered({ catastropheGuard: 0 })).toBe(false)
    expect(catastropheGuardOffered({ catastropheGuard: '1' })).toBe(false)
  })

  test('an older app on this server still starts where it asked: nothing sent or "auto" asks first', async () => {
    conversation('old-none')
    conversation('old-auto')
    conversation('new-bypass')
    expect(await firstTurn('old-none')).toBe(false)
    expect(await firstTurn('old-auto', 'auto')).toBe(false)
    expect(await firstTurn('new-bypass', 'bypass')).toBe(true)
  })

  test('Berga, a voice call and a webhook dispatch stay out of full access even when the app sends it', async () => {
    conversation('berga', { metadata: { source: 'agent.berga' } })
    conversation('voice', { voiceBorn: true })
    conversation('webhook', { webhookDispatched: true })
    for (const sessionId of ['berga', 'voice', 'webhook'])
      expect(await firstTurn(sessionId, 'bypass')).toBe(false)
  })
})
