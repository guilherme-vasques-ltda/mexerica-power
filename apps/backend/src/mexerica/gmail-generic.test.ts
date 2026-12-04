import { describe, expect, test } from 'bun:test'

import { gmailInitialName } from './connection-name-sources'
import {
  genericGmailAccount,
  gmailMigrationPlan,
  migrateGmailBot,
  openGmailAccounts,
} from './gmail-generic'

import type { ConnectionPolicy } from './connection-policy'
import type { ConnectionPair, ConnectionPolicyStore } from './connection-policy-store'
import type { GmailGenericDeps } from './gmail-generic'

const A = 'a'.repeat(24)
const B = 'b'.repeat(24)
const C = 'c'.repeat(24)
const bot = { teamId: 't'.repeat(24), botId: 'bot-1', userId: 'owner' }

function memory(accounts: string[]) {
  const policies = new Map<string, ConnectionPolicy>()
  const done = new Set<string>()
  const key = (pair: ConnectionPair) => `${pair.teamId}|${pair.botId}|${pair.connection}`
  const store: ConnectionPolicyStore = {
    read: async (pair) => policies.get(key(pair)) ?? null,
    save: async (pair, policy, expected) => {
      const current = policies.get(key(pair))

      if ((current?.revision ?? 0) !== expected) return null
      const next = { ...policy, revision: expected + 1 }

      policies.set(key(pair), next)

      return next
    },
  }
  const deps: GmailGenericDeps = {
    store,
    accounts: async () => accounts,
    migrated: async (id) => done.has(id),
    markMigrated: async (id) => {
      done.add(id)
    },
  }
  const mode = (id: string) =>
    policies.get(key({ teamId: bot.teamId, botId: bot.botId, connection: `personal:${id}` }))?.mode

  return { deps, store, mode, accounts }
}

describe('moving named Gmail accounts to the per bot permissions', () => {
  test('the account in use stays open; every other one closes, even one listed but not in use', () => {
    expect(gmailMigrationPlan([A, B, C], B)).toEqual([
      { id: A, mode: 'none' },
      { id: B, mode: 'all' },
      { id: C, mode: 'none' },
    ])
    expect(gmailMigrationPlan([A, B], null)).toEqual([
      { id: A, mode: 'none' },
      { id: B, mode: 'none' },
    ])
  })

  test('the migration writes the plan once and never touches a choice the owner made', async () => {
    const m = memory([A, B, C])

    await m.store.save(
      { teamId: bot.teamId, botId: bot.botId, connection: `personal:${C}` },
      { mode: 'all', effects: [] },
      0,
      'owner',
    )
    await migrateGmailBot(bot, A, m.deps)
    expect([m.mode(A), m.mode(B), m.mode(C)]).toEqual(['all', 'none', 'all'])

    // A second run, even with another account in use, changes nothing.
    await migrateGmailBot(bot, B, m.deps)
    expect([m.mode(A), m.mode(B)]).toEqual(['all', 'none'])
  })

  test('an account added after the migration starts closed', async () => {
    const m = memory([A])

    await migrateGmailBot(bot, A, m.deps)
    m.accounts.push(B)
    expect(await openGmailAccounts(bot, m.deps)).toEqual([A])
  })

  test('a bot without Gmail before stays without it', async () => {
    const m = memory([A, B])

    await expect(genericGmailAccount(bot, null, undefined, m.deps)).rejects.toMatchObject({
      code: 'personal_credential_account_required',
    })
    await expect(genericGmailAccount(bot, null, A, m.deps)).rejects.toMatchObject({
      code: 'personal_credential_not_selected',
    })
  })

  test('the only open account is used; a named one must be open; several need a name', async () => {
    const m = memory([A, B])

    expect(await genericGmailAccount(bot, A, undefined, m.deps)).toBe(A)
    await expect(genericGmailAccount(bot, A, B, m.deps)).rejects.toMatchObject({
      code: 'personal_credential_not_selected',
    })
    await m.store.save(
      { teamId: bot.teamId, botId: bot.botId, connection: `personal:${B}` },
      { mode: 'all', effects: [] },
      1,
      'owner',
    )
    await expect(genericGmailAccount(bot, A, undefined, m.deps)).rejects.toMatchObject({
      code: 'personal_credential_account_required',
    })
    expect(await genericGmailAccount(bot, A, B, m.deps)).toBe(B)
  })

  test('the automatic Gmail name becomes its number; a chosen name stays a name', () => {
    expect(gmailInitialName('Gmail 3')).toEqual({ number: 3 })
    expect(gmailInitialName('Trabalho')).toEqual({ name: 'Trabalho' })
    expect(gmailInitialName('Gmail pessoal')).toEqual({ name: 'Gmail pessoal' })
  })
})
