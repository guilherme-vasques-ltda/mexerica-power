// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { beforeEach, expect, mock, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { createBot } from '@/lib/agent/bots'
import { noConversationCredentials } from '@/lib/agent/db/credential-access'
import { useAutoModeStore } from '@/lib/test/doubles/auto-mode-store'
import { useDb } from '@/lib/test/doubles/db'

import { accountBotsAtConnect, openAccountsToNewBot } from '../account-bots'
import { botsToConfirm, confirmBots } from '../connection-bot-access'
import { enforceMcpConnectionPolicy } from '../connection-policy-mcp'
import {
  allBotsOf,
  authorizeConnectionDispatch,
  choicesInForce,
  enforceConfiguredConnectionPolicy,
  mongoConnectionPolicyStore as policies,
} from '../connection-policy-store'
import { grantViewOf } from '../linear/connections'
import { accountGate } from '../official-mcp/kept-accounts'

import type { NewBot } from '@/lib/agent/bots'
import type { AgentConversation } from '@/lib/agent/db'
import type { ConnectionPolicy } from '../connection-policy'
import type { ConnectionPair } from '../connection-policy-store'

const teamId = 'team'
const userId = 'owner'
const botId = 'incoming'
const scope = { teamId, ownerId: userId }
const account = { teamId, userId }
const serverId = '11223344556677889900aabb'
const pair = (connection: string, id = botId) => ({ teamId, botId: id, connection })
const key = (row: ConnectionPair) => JSON.stringify([row.teamId, row.botId, row.connection])
const read = { effects: ['read' as const], verified: true }
const rows = new Map<string, ConnectionPair & ConnectionPolicy>()
const bots = new Map<string, AgentConversation>()
const opened = mock(() => Promise.resolve({}))

type Update = { $setOnInsert: AgentConversation; $set?: Partial<AgentConversation> }
const writes: Update[] = []

type Projection = { projection: Record<string, number> }
const projected = (bot: AgentConversation, { projection }: Projection) =>
  Object.fromEntries(Object.entries(bot).filter(([field]) => projection[field]))

// Exercise the real first write, account lists and dispatch gates with in-memory collections.
const conversations = {
  updateOne: ({ sessionId }: AgentConversation, update: Update) => {
    writes.push(update)
    bots.set(sessionId, { ...(bots.get(sessionId) ?? update.$setOnInsert), ...update.$set })

    return Promise.resolve({ upsertedCount: 1 })
  },
  findOne: (
    { sessionId, $or }: { sessionId: string; $or?: Partial<AgentConversation>[] },
    options: Projection,
  ) => {
    const bot = bots.get(sessionId)

    if (!bot) return Promise.resolve(null)
    const matches = (match: Partial<AgentConversation>) =>
      Object.entries(match).every(
        ([field, value]) => bot[field as keyof AgentConversation] === value,
      )

    if ($or && !$or.some(matches)) return Promise.resolve(null)

    return Promise.resolve(projected(bot, options))
  },
  find: (_: unknown, options: Projection) => ({
    toArray: () => Promise.resolve([...bots.values()].map((bot) => projected(bot, options))),
  }),
}
const permissions = {
  createIndex: () => Promise.resolve('index'),
  insertOne: (row: ConnectionPair & ConnectionPolicy) => {
    rows.set(key(row), row)

    return Promise.resolve({})
  },
  updateOne: (
    filter: ConnectionPair & { revision: number },
    update: { $set: ConnectionPolicy },
  ) => {
    const current = rows.get(key(filter))

    if (current?.revision !== filter.revision) return Promise.resolve({ matchedCount: 0 })
    rows.set(key(filter), { ...current, ...update.$set })

    return Promise.resolve({ matchedCount: 1 })
  },
  findOne: (row: ConnectionPair) => Promise.resolve(rows.get(key(row)) ?? null),
  countDocuments: (row: ConnectionPair) =>
    Promise.resolve(rows.get(key(row))?.mode === 'all' ? 1 : 0),
  find: ({ botId: id }: ConnectionPair) => ({
    toArray: () => Promise.resolve([...rows.values()].filter((row) => row.botId === id)),
  }),
  distinct: () => Promise.resolve([]),
}

useDb({
  db: () => ({
    collection(name: string) {
      if (name === 'agent_conversations') return conversations
      if (name === 'mexerica_connection_policies') return permissions

      return { findOne: () => Promise.resolve(null), updateMany: opened }
    },
  }),
})
useAutoModeStore({ initializeSessionBypass: () => Promise.resolve() })

beforeEach(() => {
  rows.clear()
  bots.clear()
  writes.length = 0
  opened.mockClear()
})

const make = (id = botId, options: Partial<NewBot> = {}) =>
  createBot(
    userId,
    teamId,
    false,
    {
      source: { via: 'bot_import' },
      migration: true,
      madeByOwner: true,
      agentRuntime: 'codex',
      runtimeId: 'runtime',
      ...options,
    },
    id,
  )

test('the first insert is already closed, even with an owner and a supplied selection', async () => {
  await make(botId, {
    credentialAccess: {
      ...noConversationCredentials(userId),
      allCredentials: true,
      mcpServerIds: [serverId],
    },
  })

  expect(writes).toHaveLength(1)
  expect(writes[0]?.$setOnInsert).toMatchObject({
    migratedBot: true,
    credentialAccess: { ...noConversationCredentials(userId), updatedAt: expect.any(Date) },
  })
  expect(writes[0]?.$set).toBeUndefined()
  expect(writes[0]?.$setOnInsert).not.toHaveProperty('madeByOwner')
  expect(opened).not.toHaveBeenCalled()
})

test('a retried creation preserves credentials chosen since the first insert', async () => {
  await make()
  const access = bots.get(botId)!.credentialAccess!

  access.mcpServerIds = [serverId]
  await make()
  expect(bots.get(botId)?.credentialAccess?.mcpServerIds).toEqual([serverId])
})

test('existing and future plugin accounts stay closed until a per-account grant', async () => {
  const prior = 'composio:prior'
  const later = 'composio:later'
  const run = (connection: string, id = botId) =>
    authorizeConnectionDispatch(pair(connection, id), read, () => Promise.resolve('ran'))
  const share = (connection: string) =>
    policies.save(pair(connection, allBotsOf(userId)), { mode: 'all', effects: [] }, 0, userId)

  await share(prior)
  await make()
  // The owner can turn a Task back into a Bot. This cannot undo the migration marker.
  bots.get(botId)!.madeByOwner = true
  await openAccountsToNewBot(userId, teamId, botId)
  expect(opened).not.toHaveBeenCalled()
  await share(later)
  await make('old', { migration: false, credentialAccess: null })
  await make('normal', { migration: undefined, source: { via: 'new_bot' }, credentialAccess: null })

  for (const connection of [prior, later]) {
    await expect(run(connection)).rejects.toMatchObject({ code: 'connection_policy_denied' })
    expect(await run(connection, 'old')).toBe('ran')
    expect(await run(connection, 'normal')).toBe('ran')
  }
  expect(await choicesInForce(teamId, botId)).toEqual([])
  await policies.save(pair(prior), { mode: 'selected', effects: ['read'] }, 0, userId)
  expect(await run(prior)).toBe('ran')
  await expect(
    authorizeConnectionDispatch(
      pair(prior),
      { effects: ['delete'], verified: true },
      async () => 'ran',
    ),
  ).rejects.toMatchObject({ code: 'connection_policy_denied' })
  await expect(run(later)).rejects.toMatchObject({ code: 'connection_policy_denied' })
  await policies.save(pair(prior), { mode: 'none', effects: [] }, 1, userId)
  await expect(run(prior)).rejects.toMatchObject({ code: 'connection_policy_denied' })
})

test('all never preselects a migrated Bot, including during sign-in, but selected names it', async () => {
  await make('old', { migration: false, credentialAccess: null })
  const before = await botsToConfirm(scope)
  const choice = await confirmBots(scope, {
    mode: 'all',
    botIds: ['old'],
    listVersion: before.version,
    confirmAllActions: true,
  })

  await make()
  expect(await botsToConfirm(scope)).toEqual(before)
  await expect(
    confirmBots(scope, {
      mode: 'all',
      botIds: [botId],
      listVersion: before.version,
      confirmAllActions: true,
    }),
  ).rejects.toMatchObject({ code: 'connection_policy_changed' })
  const auto = await accountBotsAtConnect(account, choice)
  const pick = await accountBotsAtConnect(account, {
    mode: 'selected',
    botIds: [botId],
    offIds: [],
  })
  const gate = await accountGate(bots.get(botId)!)
  const _id = new ObjectId()

  expect(auto).toEqual({ botIds: ['old'], newBots: true })
  expect(gate({ ...auto, _id })).toBe(false)
  expect(gate({ ...pick, _id })).toBe(true)
  expect(await enforceConfiguredConnectionPolicy(pair('official-mcp:service'), read)).toBe(false)
})

test('MCP and calendar actions have no legacy fallback until individually authorized', async () => {
  await make()
  await make('old', { migration: false, credentialAccess: null })
  const body = new TextEncoder().encode(
    JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call' }),
  )
  const call = (sessionId: string) =>
    enforceMcpConnectionPolicy(teamId, { sessionId, userId }, serverId, body)

  bots.set('task', {
    ...bots.get(botId)!,
    sessionId: 'task',
    parentSessionId: botId,
    avatar: undefined,
    migratedBot: undefined,
  })
  await expect(call(botId)).rejects.toMatchObject({ code: 'connection_policy_denied' })
  await expect(call('task')).rejects.toMatchObject({ code: 'connection_policy_denied' })
  await call('old')
  await policies.save(pair(`mcp:${serverId}`), { mode: 'all', effects: [] }, 0, userId)
  await call(botId)
  await call('task')
  await policies.save(pair(`mcp:${serverId}`), { mode: 'none', effects: [] }, 1, userId)
  await expect(call(botId)).rejects.toMatchObject({ code: 'connection_policy_denied' })
  const calendar = pair('google-calendar:account')

  await expect(enforceConfiguredConnectionPolicy(calendar, read)).rejects.toMatchObject({
    code: 'connection_policy_denied',
  })
  await policies.save(calendar, { mode: 'selected', effects: ['read'] }, 0, userId)
  expect(await enforceConfiguredConnectionPolicy(calendar, read)).toBe(true)
})

test('an individual native Linear grant never opts into the default on another account', () => {
  const current = 'key:first'
  const future = 'key:second'
  const defaults = { account: current, botId: '*', verbs: ['edit' as const] }
  const grant = { account: current, botId, verbs: ['read' as const] }

  expect(grantViewOf([defaults], current, [botId])).toEqual({
    bots: [{ botId, verbs: [] }],
    newBots: ['edit'],
  })
  expect(grantViewOf([defaults, grant], current, [botId]).bots).toEqual([
    { botId, verbs: ['read'] },
  ])
  expect(grantViewOf([grant], future, [botId]).bots).toEqual([{ botId, verbs: [] }])
  expect(grantViewOf([defaults], current)).toEqual({ bots: [], newBots: ['edit'] })
})
