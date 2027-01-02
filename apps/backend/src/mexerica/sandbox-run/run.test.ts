import { expect, test } from 'bun:test'

import { run } from './run'
import { authorized, choose, describe } from './targets'

import type { Target } from './targets'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const ctx = {
  userId: 'admin',
  teamId: 'team',
  sessionId: 's',
  turnOrigin: 'user',
  turnHuman: true,
  turnKey: 'turn',
} as PreviewToolContext
const input: Parameters<typeof run>[1] = {
  command: 'pwd',
  justification: 'Locate workspace',
  timeoutMs: 10000,
  mode: 'auto',
  requires: ['isolated'],
  cloudEnabled: true,
  preferSandbox: true,
}
const target: Target = {
  owner: 'admin',
  id: 'account:1',
  kind: 'external',
  provider: 'e2b',
  label: 'Workspace',
  available: true,
  automatic: true,
  source: { accountId: '1', updatedAt: new Date(0) },
  capabilities: ['isolated'],
}

function fixture(after: Target[] = [target], refusal: string | null = null) {
  const events: string[] = []
  const deps: NonNullable<Parameters<typeof run>[2]> = {
    targets: async (_, id) => {
      events.push(id ?? 'list')

      return id ? after : [target]
    },
    confirm: async (_, choice, { command }) => {
      events.push('ask ' + choice.id + ' ' + command)

      return refusal
    },
    dispatch: async (_, choice) => {
      events.push('run ' + choice.id)

      return {
        status: 'ok',
        result: { stdout: '/work', stderr: '', exitCode: 0 },
        cleanupPending: true,
      }
    },
    audit: () => async (_id, _cmd, _date, entry) => {
      events.push(entry.outcome)
    },
  }

  return { deps, events }
}
test('a paid destination needs automatic opt-in or explicit selection, never leaks binding', () => {
  const manual = { ...target, automatic: false }

  expect(choose([manual], input)).toBeUndefined()
  expect(choose([manual], { ...input, targetId: manual.id })).toBe(manual)
  expect(describe(manual)).not.toHaveProperty('owner')
  expect(describe(manual)).not.toHaveProperty('source')
  expect(describe(manual).mayCharge).toBe(true)
})
test('stale, automatic and delegated turns cannot order', async () => {
  for (const patch of [
    { turnOrigin: 'trigger' as const },
    { turnHuman: false },
    { callerTurnKey: 'old' },
    { conversationOwnerUserId: 'other' },
  ]) {
    expect(await authorized({ ...ctx, ...patch })).toBe(false)
  }
})
test('after confirmation the exact sandbox runs once and reports pending cleanup', async () => {
  const { events, deps } = fixture()

  expect(await run(ctx, input, deps)).toMatchObject({ stdout: '/work', cleanupPending: true })
  expect(events).toEqual([
    'list',
    'ask account:1 pwd',
    'account:1',
    'unknown',
    'run account:1',
    'ok',
  ])
})
test('denied command never reaches the provider', async () => {
  const { events, deps } = fixture([], 'denied')

  expect(await run(ctx, input, deps)).toEqual({ error: 'denied' })
  expect(events).toEqual(['list', 'ask account:1 pwd', 'rejected'])
})
test('lost access, a new key, revoked opt-in and fallback all invalidate the approval', async () => {
  for (const rows of [
    [],
    [{ ...target, source: { accountId: '1', updatedAt: new Date(1) } }],
    [{ ...target, automatic: false }],
    [{ ...target, id: 'other' }],
    [{ ...target, owner: 'other' }],
  ]) {
    const { events, deps } = fixture(rows)

    expect(await run(ctx, input, deps)).toHaveProperty('error')
    expect(events.at(-1)).toBe('rejected')
    expect(events).not.toContain('unknown')
  }
})
test('uncertain execution is never replayed or echoed', async () => {
  const { deps, events } = fixture()

  deps.dispatch = async () => {
    events.push('once')
    throw new Error('sensitive')
  }
  const result = await run(ctx, input, deps)

  expect(result).toHaveProperty('error')
  expect(JSON.stringify(result)).not.toContain('sensitive')
  expect(events.slice(-3)).toEqual(['unknown', 'once', 'error'])
})
